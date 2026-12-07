package aura

import (
	"context"
	"testing"

	"github.com/metacubex/mihomo/adapter"
	"github.com/metacubex/mihomo/adapter/outbound"
)

func TestProtectionRequiresIndependentMatchingSupportedEvidence(t *testing.T) {
	for _, country := range []string{"US", "JP", "SG", "TW", "GB", "DE"} {
		if err := approveEgress(egressEvidence{"8.8.8.8", country, "cloudflare"}, egressEvidence{"8.8.8.8", country, "ipsb"}); err != nil {
			t.Fatalf("expected %s to be approved, got: %v", country, err)
		}
	}
	good := egressEvidence{"8.8.8.8", "US", "one"}
	for _, other := range []egressEvidence{
		{"8.8.8.8", "US", "one"},
		{"1.1.1.1", "US", "two"},
		{"8.8.8.8", "JP", "two"},
		{"8.8.8.8", "", "two"},
		{"invalid", "US", "two"},
	} {
		if err := approveEgress(good, other); err == nil {
			t.Fatalf("accepted unverified evidence: %+v", other)
		}
	}
	// 受限国家/地区即使双源一致也不得放行
	for _, blocked := range []string{"CN", "HK", "MO", "RU", "IR", "KP"} {
		if err := approveEgress(egressEvidence{"8.8.8.8", blocked, "cloudflare"}, egressEvidence{"8.8.8.8", blocked, "ipsb"}); err == nil {
			t.Fatalf("accepted restricted region %s", blocked)
		}
	}
	for _, ip := range []string{"127.0.0.1", "10.0.0.1", "198.18.0.1", "::1", "fc00::1"} {
		if err := approveEgress(egressEvidence{ip, "US", "one"}, egressEvidence{ip, "US", "two"}); err == nil {
			t.Fatalf("accepted non-public IP %s", ip)
		}
	}
}

func TestProtectionRejectsDirectBeforeNetwork(t *testing.T) {
	if _, err := verifyProtectedEgress(context.Background(), adapter.NewProxy(outbound.NewDirect())); err == nil {
		t.Fatal("DIRECT cannot be approved")
	}
}
