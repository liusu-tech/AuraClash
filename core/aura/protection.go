package aura

import (
	"context"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"net/netip"
	"slices"
	"strings"
	"sync"
	"time"

	C "github.com/metacubex/mihomo/constant"
	"github.com/metacubex/mihomo/tunnel"
)

type egressEvidence struct {
	IP      string `json:"ip"`
	Country string `json:"country"`
	Source  string `json:"source"`
}

type protectionProof struct {
	IP       string   `json:"ip"`
	Country  string   `json:"country"`
	Sources  []string `json:"sources"`
	Chain    []string `json:"chain"`
	Endpoint string   `json:"endpoint"`
}

// Claude 明确受限或高封号风险的出口国家/地区代码；其余合规两字母 ISO 国家代码均允许核验通过。
var unsupportedClaudeCountries = map[string]bool{
	"CN": true, "HK": true, "MO": true,
	"RU": true, "BY": true, "IR": true,
	"KP": true, "SY": true, "CU": true,
}

func supportedClaudeCountry(code string) bool {
	c := strings.ToUpper(strings.TrimSpace(code))
	if len(c) != 2 || c[0] < 'A' || c[0] > 'Z' || c[1] < 'A' || c[1] > 'Z' {
		return false
	}
	return !unsupportedClaudeCountries[c]
}

func protectedPublicIP(ip netip.Addr) bool {
	ip = ip.Unmap()
	if !publicIP(ip) || !ip.IsGlobalUnicast() {
		return false
	}
	for _, prefix := range []string{"0.0.0.0/8", "192.0.0.0/24", "192.0.2.0/24", "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24", "240.0.0.0/4", "2001:db8::/32"} {
		if netip.MustParsePrefix(prefix).Contains(ip) {
			return false
		}
	}
	return true
}

func approveEgress(a, b egressEvidence) error {
	ip, err := netip.ParseAddr(strings.TrimSpace(a.IP))
	if err != nil || !protectedPublicIP(ip) {
		return fmt.Errorf("COUNTRY_UNKNOWN: 出口不是可核验的公网地址")
	}
	other, err := netip.ParseAddr(strings.TrimSpace(b.IP))
	if err != nil || ip.Unmap() != other.Unmap() || a.Source == b.Source || a.Source == "" || b.Source == "" {
		return fmt.Errorf("EVIDENCE_CONFLICT: 两个来源未确认同一个出口")
	}
	ca := strings.ToUpper(strings.TrimSpace(a.Country))
	cb := strings.ToUpper(strings.TrimSpace(b.Country))
	if ca == "" || cb == "" {
		return fmt.Errorf("COUNTRY_UNKNOWN: 未能识别节点出口所属国家或地区")
	}
	if ca != cb {
		return fmt.Errorf("COUNTRY_MISMATCH: 两个来源识别的出口地区不一致（%s / %s）", ca, cb)
	}
	if !supportedClaudeCountry(ca) {
		return fmt.Errorf("COUNTRY_UNSUPPORTED: 节点出口位于受限地区（%s），请切换美/日/新/台/欧等合规节点", ca)
	}
	return nil
}

// fetchSecondEvidence 依次尝试多个独立 GeoIP 服务，避免单一免费接口（如 ipapi.co）对共享代理 IP 触发 429 限流。
func fetchSecondEvidence(ctx context.Context, client *http.Client) (egressEvidence, error) {
	type provider struct {
		name  string
		url   string
		parse func(string) (string, string, bool)
	}
	providers := []provider{
		{
			name: "ipsb",
			url:  "https://api.ip.sb/geoip",
			parse: func(body string) (string, string, bool) {
				var v struct {
					IP      string `json:"ip"`
					Country string `json:"country_code"`
				}
				if json.Unmarshal([]byte(body), &v) != nil || v.IP == "" || v.Country == "" {
					return "", "", false
				}
				return v.IP, v.Country, true
			},
		},
		{
			name: "ipwhois",
			url:  "https://ipwho.is/",
			parse: func(body string) (string, string, bool) {
				var v struct {
					Success bool   `json:"success"`
					IP      string `json:"ip"`
					Country string `json:"country_code"`
				}
				if json.Unmarshal([]byte(body), &v) != nil || !v.Success || v.IP == "" || v.Country == "" {
					return "", "", false
				}
				return v.IP, v.Country, true
			},
		},
		{
			name: "ipapi",
			url:  "https://ipapi.co/json/",
			parse: func(body string) (string, string, bool) {
				var v struct {
					IP      string `json:"ip"`
					Country string `json:"country_code"`
					Error   bool   `json:"error"`
				}
				if json.Unmarshal([]byte(body), &v) != nil || v.Error || v.IP == "" || v.Country == "" {
					return "", "", false
				}
				return v.IP, v.Country, true
			},
		},
	}
	for _, p := range providers {
		res, err := fetch(ctx, client, p.url, nil)
		if err != nil || res.status != http.StatusOK {
			continue
		}
		if ip, country, ok := p.parse(res.body); ok {
			return egressEvidence{IP: strings.TrimSpace(ip), Country: strings.ToUpper(strings.TrimSpace(country)), Source: p.name}, nil
		}
	}
	return egressEvidence{}, fmt.Errorf("COUNTRY_UNKNOWN: 备用出口地区核验服务均不可用或已限额，请稍后重试")
}

func verifyProtectedEgress(ctx context.Context, p C.Proxy) (*protectionProof, error) {
	if proxyNode([]string{p.Name()}, map[string]C.Proxy{p.Name(): p}) == "" {
		return nil, fmt.Errorf("NODE_UNSUPPORTED: 必须选择具体代理节点")
	}
	var mu sync.Mutex
	var chain []string
	var used []net.Conn
	dial := func(ctx context.Context, network, addr string) (net.Conn, error) {
		md := &C.Metadata{NetWork: C.TCP, Type: C.INNER}
		if err := md.SetRemoteAddress(addr); err != nil {
			return nil, err
		}
		conn, err := p.DialContext(ctx, md)
		if err != nil {
			return nil, fmt.Errorf("NODE_UNREACHABLE: 节点拨号失败")
		}
		current := []string(conn.Chains())
		if proxyNode(current, tunnel.Proxies()) != p.Name() {
			_ = conn.Close()
			return nil, fmt.Errorf("PATH_UNVERIFIED: 未确认走指定代理节点")
		}
		mu.Lock()
		defer mu.Unlock()
		if len(chain) > 0 && !slices.Equal(chain, current) {
			_ = conn.Close()
			return nil, fmt.Errorf("NODE_IDENTITY_CHANGED: 两次请求的节点链路不同")
		}
		chain = current
		used = append(used, conn)
		return conn, nil
	}
	client := newClient(dial, 8*time.Second, false)
	defer client.CloseIdleConnections()
	first, err := fetch(ctx, client, "https://www.cloudflare.com/cdn-cgi/trace", nil)
	if err != nil || first.status != http.StatusOK {
		return nil, fmt.Errorf("COUNTRY_UNKNOWN: Cloudflare 出口核验失败")
	}
	b, err := fetchSecondEvidence(ctx, client)
	if err != nil {
		return nil, err
	}
	a := egressEvidence{
		IP:      strings.TrimSpace(traceField(first.body, "ip")),
		Country: strings.ToUpper(strings.TrimSpace(traceField(first.body, "loc"))),
		Source:  "cloudflare",
	}
	if err := approveEgress(a, b); err != nil {
		return nil, err
	}
	mu.Lock()
	defer mu.Unlock()
	if len(chain) == 0 || len(used) == 0 {
		return nil, fmt.Errorf("PATH_UNVERIFIED: 未确认实际代理路径")
	}
	// gRPC / QUIC 等传输层在收到应答后才稳定填充 RemoteAddr，统一在请求完成后核对拨号端点
	var dialEndpoint string
	for _, conn := range used {
		remote := conn.RemoteAddr()
		if remote == nil {
			return nil, fmt.Errorf("PATH_UNVERIFIED: 未确认具体节点的公网拨号上游")
		}
		host, _, err := net.SplitHostPort(remote.String())
		endpoint, parseErr := netip.ParseAddr(host)
		if err != nil || parseErr != nil || !protectedPublicIP(endpoint) {
			return nil, fmt.Errorf("PATH_UNVERIFIED: 未确认具体节点的公网拨号上游")
		}
		if dialEndpoint != "" && dialEndpoint != remote.String() {
			return nil, fmt.Errorf("NODE_ENDPOINT_CHANGED: 核验期间拨号上游发生变化")
		}
		dialEndpoint = remote.String()
	}
	return &protectionProof{a.IP, a.Country, []string{a.Source, b.Source}, chain, dialEndpoint}, nil
}

func handleProtectionVerify(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Proxy string `json:"proxy"`
	}
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&req) != nil || req.Proxy == "" || len(req.Proxy) > 512 {
		writeError(w, http.StatusBadRequest, "INVALID_NODE: 需要具体节点")
		return
	}
	p, err := lookupProxy(req.Proxy)
	if err != nil {
		writeError(w, http.StatusBadRequest, "NODE_NOT_FOUND: 节点不存在")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 18*time.Second)
	defer cancel()
	proof, err := verifyProtectedEgress(ctx, p)
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, proof)
}
