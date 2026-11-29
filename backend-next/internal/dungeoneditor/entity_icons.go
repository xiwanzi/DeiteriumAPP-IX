package dungeoneditor

import (
	"image"
	"math"
)

func (recipe mobRecipe) draw(tex image.Image) []iconFace {
	if recipe.Size[0] <= 0 || recipe.Size[1] <= 0 {
		return nil
	}
	indices := [6][4]int{{5, 4, 0, 1}, {2, 3, 7, 6}, {0, 4, 7, 3}, {1, 0, 3, 2}, {5, 1, 2, 6}, {4, 5, 6, 7}}
	var out []iconFace
	for _, box := range recipe.Boxes {
		if len(box) < 12 {
			continue
		}
		x, y, z, w, h, d := box[0], box[1], box[2], box[3], box[4], box[5]
		u, v, grow, mirror := box[6], box[7], box[8], box[9] != 0
		lx, hx := x-grow, x+w+grow
		if mirror {
			lx, hx = hx, lx
		}
		ly, hy, lz, hz := y-grow, y+h+grow, z-grow, z+d+grow
		raw := [8][3]float64{{lx, ly, lz}, {hx, ly, lz}, {hx, hy, lz}, {lx, hy, lz}, {lx, ly, hz}, {hx, ly, hz}, {hx, hy, hz}, {lx, hy, hz}}
		part := int(box[10])
		if part < 0 || part >= len(recipe.Parts) {
			continue
		}
		matrix := recipe.Parts[part]
		var vertices [8]iconPoint
		for i, p := range raw {
			n := iconPoint{x: p[0], y: p[1], z: p[2]}
			if len(matrix) == 12 {
				row := func(i int) float64 { return matrix[i]*p[0] + matrix[i+1]*p[1] + matrix[i+2]*p[2] + matrix[i+3] }
				n.x, n.y, n.z = row(0), row(4), row(8)
			}
			n.y, n.z = -n.y, -n.z
			n = rotateIcon(n, recipe.Rotation[1], recipe.Rotation[0])
			s, c := math.Sincos(recipe.Rotation[2] * math.Pi / 180)
			n.x, n.y = n.x*c-n.y*s, n.x*s+n.y*c
			vertices[i] = n
		}
		b, c, e, top, bottom := u+d, u+d+w, u+d+w+d, v+d, v+d+h
		uv := [6][4]float64{{b, v, c, top}, {c, top, c + w, v}, {u, top, b, bottom}, {b, top, c, bottom}, {c, top, e, bottom}, {e, top, e + w, bottom}}
		for face, faceIndices := range indices {
			var points [4]iconPoint
			for i := range points {
				textureIndex := i
				if mirror {
					textureIndex = 3 - i
				}
				p := vertices[faceIndices[textureIndex]]
				p.u = uv[face][0] / recipe.Size[0]
				if textureIndex == 0 || textureIndex == 3 {
					p.u = uv[face][2] / recipe.Size[0]
				}
				p.v = uv[face][3] / recipe.Size[1]
				if textureIndex < 2 {
					p.v = uv[face][1] / recipe.Size[1]
				}
				points[i] = p
			}
			a, b, c := points[0], points[1], points[2]
			dx, dy, dz := b.x-a.x, b.y-a.y, b.z-a.z
			fx, fy, fz := c.x-a.x, c.y-a.y, c.z-a.z
			nx, ny, nz := dy*fz-dz*fy, dz*fx-dx*fz, dx*fy-dy*fx
			if nz <= 1e-7 {
				continue
			}
			length := math.Sqrt(nx*nx + ny*ny + nz*nz)
			shade := min(1, .64+.3*max(0, ny/length)+.09*nz/length)
			out = append(out, iconFace{points, tex, shade})
		}
	}
	return out
}
