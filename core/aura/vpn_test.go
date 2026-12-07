//go:build android || linux

package aura

import (
	"testing"
	"time"
)

func resetVPNStateForTest() {
	vpn.Lock()
	vpn.hasLimits = false
	vpn.notAfter = 0
	vpn.floor = 0
	vpn.traffic = nil
	vpn.limited = ""
	vpn.Unlock()
	vpnNow = time.Now
}

func TestVPNLimitsEvaluation(t *testing.T) {
	defer resetVPNStateForTest()
	origUsage := Usage
	Usage = newUsageStore("")
	defer func() { Usage = origUsage }()

	fixed := time.Unix(1_800_000_000, 0)
	vpnNow = func() time.Time { return fixed }

	// 1. 正常在有效期内且流量充足时不触发限制
	if _, err := handleVPN(vpnRequest{
		Op:       "limits",
		NotAfter: fixed.Unix() + 3600,
		Floor:    fixed.Unix(),
		Traffic:  &vpnTrafficLimit{Tag: "sub1", From: fixed.Unix() - 3600, Bytes: 1024, Until: fixed.Unix() + 3600},
	}, nil); err != nil {
		t.Fatalf("limits 失败: %v", err)
	}
	if got := evaluateAndEnforceLimits(); got != "" {
		t.Fatalf("正常期内不应触发限制，实际=%q", got)
	}

	// 2. 时钟被往回调超过 5 分钟 -> clock
	vpnNow = func() time.Time { return fixed.Add(-10 * time.Minute) }
	if got := evaluateAndEnforceLimits(); got != "clock" {
		t.Fatalf("时钟回调应返回 clock，实际=%q", got)
	}

	// 3. 恢复时间并越过 notAfter -> expired
	vpnNow = func() time.Time { return fixed.Add(2 * time.Hour) }
	if got := evaluateAndEnforceLimits(); got != "expired" {
		t.Fatalf("到期应返回 expired，实际=%q", got)
	}

	// 4. 更新有效限额后，Bytes <= 0 -> traffic
	vpnNow = func() time.Time { return fixed }
	if _, err := handleVPN(vpnRequest{
		Op:       "limits",
		NotAfter: fixed.Unix() + 7200,
		Floor:    fixed.Unix(),
		Traffic:  &vpnTrafficLimit{Tag: "sub1", From: fixed.Unix() - 60, Bytes: 0, Until: fixed.Unix() + 3600},
	}, nil); err != nil {
		t.Fatalf("更新限额失败: %v", err)
	}
	if got := evaluateAndEnforceLimits(); got != "traffic" {
		t.Fatalf("配额用尽应返回 traffic，实际=%q", got)
	}

	// 5. 清空限额后允许恢复（直至 start 拒绝解除）
	if _, err := handleVPN(vpnRequest{
		Op:       "limits",
		NotAfter: fixed.Unix() + 7200,
		Floor:    fixed.Unix(),
		Traffic:  nil,
	}, nil); err != nil {
		t.Fatalf("解除限额失败: %v", err)
	}
	if got := evaluateAndEnforceLimits(); got != "" {
		t.Fatalf("解除后不应受限，实际=%q", got)
	}
}
