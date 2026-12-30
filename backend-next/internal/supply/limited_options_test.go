package supply

import "testing"

func TestLimitedOptionsValidation(t *testing.T) {
	d := Definition{Name: "测试", Title: "测试", Kind: "LIMITED", LimitedScheme: "120",
		Rewards: []Reward{{Key: "a", Name: "配额", Stars: 4, Weight: 1, QuotaAmount: 20}, {Key: "b", Name: "蓝铁矿", Stars: 3, Weight: 1, Quantity: 3}}}
	if err := d.Validate(false); err != nil {
		t.Fatal(err)
	}
	d.FreezeRules()
	if len(d.Schemes()) != 1 || d.Schemes()[0] != "120" || len(d.Rules) != 1 {
		t.Fatal(d)
	}
	if _, _, _, err := d.Rule("80"); err == nil {
		t.Fatal("rejected scheme")
	}
	if _, scope, _, err := d.Rule("120"); scope != "limited:120" || err != nil {
		t.Fatal(scope, err)
	}
	for _, bad := range []Reward{{Stars: 6, QuotaAmount: 1}, {Stars: 4, QuotaAmount: -1}, {Stars: 4, QuotaAmount: 10, ItemRef: "foo:bar"}, {Stars: 4, QuotaAmount: 10, Quantity: 2}, {Stars: 2}, {Stars: 3, Quantity: 65}} {
		bad.Key, bad.Name, bad.Weight = "bad", "bad", 1
		d.Rewards = []Reward{bad}
		if d.Validate(false) == nil {
			t.Fatal(bad)
		}
	}
	d.LimitedScheme = ""
	if len(d.Schemes()) != 2 {
		t.Fatal("legacy options changed")
	}
}
