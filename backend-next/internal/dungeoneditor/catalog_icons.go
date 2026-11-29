package dungeoneditor

import (
	"bytes"
	"encoding/base64"
	"image"
	"image/color"
	"image/draw"
	"image/png"
	"math"
)

const iconSide = 64

type iconPoint struct{ x, y, z, u, v float64 }
type iconFace struct {
	points [4]iconPoint
	tex    image.Image
	shade  float64
}

func rotateIcon(p iconPoint, yaw, pitch float64) iconPoint {
	s, c := math.Sincos(yaw * math.Pi / 180)
	p.x, p.z = p.x*c+p.z*s, p.z*c-p.x*s
	s, c = math.Sincos(pitch * math.Pi / 180)
	p.y, p.z = p.y*c-p.z*s, p.y*s+p.z*c
	return p
}

func edgeIcon(a, b iconPoint, x, y float64) float64 {
	return (x-a.x)*(b.y-a.y) - (y-a.y)*(b.x-a.x)
}

func encodeIcon(img image.Image) string {
	var buf bytes.Buffer
	if png.Encode(&buf, img) != nil {
		return ""
	}
	return base64.StdEncoding.EncodeToString(buf.Bytes())
}

func imageIcon(texture image.Image) string {
	if texture == nil {
		return ""
	}
	out := image.NewNRGBA(image.Rect(0, 0, iconSide, iconSide))
	paintSprite(out, texture, draw.Src)
	return encodeIcon(out)
}

func paintSprite(out *image.NRGBA, texture image.Image, op draw.Op) {
	bounds := texture.Bounds()
	scale := float64(iconSide) / float64(max(bounds.Dx(), bounds.Dy()))
	w, h := max(1, int(float64(bounds.Dx())*scale)), max(1, int(float64(bounds.Dy())*scale))
	dst := image.Rect((iconSide-w)/2, (iconSide-h)/2, (iconSide-w)/2+w, (iconSide-h)/2+h)
	canvas := image.NewNRGBA(dst)
	for y := range h {
		for x := range w {
			canvas.Set(dst.Min.X+x, dst.Min.Y+y, texture.At(bounds.Min.X+x*bounds.Dx()/w, bounds.Min.Y+y*bounds.Dy()/h))
		}
	}
	draw.Draw(out, dst, canvas, dst.Min, op)
}

func renderIcon(faces []iconFace) string {
	minX, minY, maxX, maxY := math.Inf(1), math.Inf(1), math.Inf(-1), math.Inf(-1)
	for _, face := range faces {
		for _, p := range face.points {
			minX, minY, maxX, maxY = min(minX, p.x), min(minY, p.y), max(maxX, p.x), max(maxY, p.y)
		}
	}
	extent := max(maxX-minX, maxY-minY)
	if extent <= 0 || math.IsInf(extent, 0) || math.IsNaN(extent) {
		return ""
	}
	scale := float64(iconSide-5) / extent
	out := image.NewNRGBA(image.Rect(0, 0, iconSide, iconSide))
	var depth [iconSide * iconSide]float64
	for i := range depth {
		depth[i] = math.Inf(-1)
	}
	drew := false
	for _, face := range faces {
		p := face.points
		for i := range p {
			p[i].x = float64(iconSide)/2 + (p[i].x-(minX+maxX)*.5)*scale
			p[i].y = float64(iconSide)/2 - (p[i].y-(minY+maxY)*.5)*scale
		}
		for _, corners := range [][3]int{{0, 1, 2}, {0, 2, 3}} {
			a, b, c := p[corners[0]], p[corners[1]], p[corners[2]]
			area := edgeIcon(a, b, c.x, c.y)
			if math.Abs(area) < 1e-6 {
				continue
			}
			for y := max(0, int(math.Floor(min(a.y, b.y, c.y)))); y < min(iconSide, int(math.Ceil(max(a.y, b.y, c.y)))); y++ {
				for x := max(0, int(math.Floor(min(a.x, b.x, c.x)))); x < min(iconSide, int(math.Ceil(max(a.x, b.x, c.x)))); x++ {
					px, py := float64(x)+.5, float64(y)+.5
					m, n := edgeIcon(b, c, px, py)/area, edgeIcon(c, a, px, py)/area
					k := 1 - m - n
					if min(m, n, k) < -1e-6 {
						continue
					}
					i := y*iconSide + x
					z := m*a.z + n*b.z + k*c.z
					if z < depth[i] {
						continue
					}
					bounds := face.tex.Bounds()
					u := min(bounds.Dx()-1, max(0, int((m*a.u+n*b.u+k*c.u)*float64(bounds.Dx()))))
					v := min(bounds.Dy()-1, max(0, int((m*a.v+n*b.v+k*c.v)*float64(bounds.Dy()))))
					pixel := color.NRGBAModel.Convert(face.tex.At(bounds.Min.X+u, bounds.Min.Y+v)).(color.NRGBA)
					if pixel.A == 0 {
						continue
					}
					scale := face.shade
					pixel.R, pixel.G, pixel.B = uint8(float64(pixel.R)*scale), uint8(float64(pixel.G)*scale), uint8(float64(pixel.B)*scale)
					out.SetNRGBA(x, y, pixel)
					depth[i], drew = z, true
				}
			}
		}
	}
	if !drew {
		return ""
	}
	return encodeIcon(out)
}

func cubeIcon(top, side, front image.Image) string {
	var faces []iconFace
	for i, tex := range []image.Image{top, side, front} {
		if tex == nil {
			continue
		}
		positions := [3][4][3]float64{
			{{-1, 1, -1}, {1, 1, -1}, {1, 1, 1}, {-1, 1, 1}},
			{{1, 1, 1}, {1, 1, -1}, {1, -1, -1}, {1, -1, 1}},
			{{-1, 1, 1}, {1, 1, 1}, {1, -1, 1}, {-1, -1, 1}},
		}
		var points [4]iconPoint
		for j, v := range positions[i] {
			points[j] = rotateIcon(iconPoint{v[0], v[1], v[2], []float64{0, 1, 1, 0}[j], []float64{0, 0, 1, 1}[j]}, -35, 25)
		}
		faces = append(faces, iconFace{points, tex, []float64{1, .69, .83}[i]})
	}
	return renderIcon(faces)
}
