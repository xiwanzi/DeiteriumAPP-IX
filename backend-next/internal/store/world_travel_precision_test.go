package store

import "testing"

func TestTravelCMIPrecision(t *testing.T) {
	for _, pair := range [][2]TravelPose{
		{{"minecraft:overworld", "amiya", -1535.762499988079, 133.1875, -2043.4725148153616, -89.4845, 4.8417487},
			{"minecraft:overworld", "amiya", -1535.76, 133.18, -2043.47, -89.48, 4.84}},
		{{"minecraft:overworld", "amiya", 6304.589349728915, 73, -1037.2218975052779, 0.13702989, -0.7207153},
			{"minecraft:overworld", "amiya", 6304.58, 73, -1037.22, 0.13, -0.72}},
	} {
		a, b := pair[0], pair[1]
		if !a.sameCMISite(b) || !b.sameCMISite(a) {
			t.Fatal("CMI persistence truncated pose")
		}
		c := a
		c.Epoch = "other"
		if c.sameCMISite(b) {
			t.Fatal("different map")
		}
		c = a
		c.Dimension = "minecraft:the_end"
		if c.sameCMISite(b) {
			t.Fatal("different dimension")
		}
		c = a
		c.X += .00001
		if c.sameCMISite(a) {
			t.Fatal("unrelated high-precision move")
		}
		c = b
		c.Yaw += 45
		if c.sameCMISite(a) {
			t.Fatal("new orientation")
		}
		c = b
		c.Y += 1
		if c.sameCMISite(a) {
			t.Fatal("new block")
		}
	}
}
