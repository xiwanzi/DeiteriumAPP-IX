package supply

import "testing"

func TestLimited120SharesCounterAndTargetAcrossBothBlueprints(t *testing.T) {
	for _, target := range []int{100, 110, 120} {
		a := Definition{Kind: "LIMITED", Name: "数字漂泊者"}
		b := Definition{Kind: "LIMITED", Name: "弹道镰刀"}
		a.FreezeRules()
		b.FreezeRules()
		state := map[string]Pity{}
		picks := 0
		random := func(n int) (int, error) {
			if n == 21 {
				picks++
				return target - 100, nil
			}
			return n - 1, nil
		}
		for i := 1; i <= target; i++ {
			d, gun := a, "drifter:digital_drifter"
			if i > 60 {
				d, gun = b, "scyth3:ballistic_scyth3"
			}
			rule, scope, currency, err := d.Rule("120")
			if err != nil || scope != "limited:120" || rule.GoldPPM != 12000 || currency != "LIMITED" {
				t.Fatal(err, rule, scope, currency)
			}
			rewards := []Reward{{Stars: 6, GunID: gun, Weight: 1, UP: true}, {Stars: 5, Weight: 1}}
			rolls, next, err := Draw(rule, state[scope], rewards, 1, random)
			if err != nil {
				t.Fatal(err)
			}
			if rolls[0].Before != i-1 || rolls[0].Guaranteed != (i == target) || rolls[0].Target != target {
				t.Fatal(i, rolls)
			}
			if i == target && (rolls[0].Reward.GunID != "scyth3:ballistic_scyth3" || next.Count != 0 || picks != 2) {
				t.Fatal(i, next, picks)
			}
			state[scope] = next
		}
		_, scope, _, _ := a.Rule("120")
		if state[scope].Count != 0 || state[scope].Cycle != 1 {
			t.Fatal(state)
		}
		_, other, _, _ := a.Rule("80")
		if other == scope {
			t.Fatal("80 must not modify 120")
		}
	}
}
