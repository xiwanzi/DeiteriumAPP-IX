/** Axis-aligned edit surfaces in local block coordinates, shared by rendering and picking. */
export type BlockBox = readonly[number, number, number, number, number, number];
export const cube: BlockBox = [0, 0, 0, 1, 1, 1];
const box = (x: number, y: number, z: number, X: number, Y: number, Z: number):
    BlockBox => [x / 16, y / 16, z / 16, X / 16, Y / 16, Z / 16];
const directions = ['north', 'east', 'south', 'west'];
function rotate(shape: BlockBox, turns: number): BlockBox {
  let [x, y, z, X, Y, Z] = shape;
  for (let n = 0; n < (turns + 4) % 4; n++) [x, z, X, Z] = [1 - Z, x, 1 - z, X];
  return [x, y, z, X, Y, Z];
}
export function blockShape(state: string, name: string, barriers = false) {
  const props = new Map([...state.matchAll(/([a-z_]+)\s*[:=]\s*["']?([a-z0-9_]+)["']?/g)].map(m => [m[1], m[2]]));
  const facing = Math.max(0, directions.indexOf(props.get('facing') || 'north'));
  const mapped = name.startsWith('minecraft:');
  let boxes: BlockBox[] = [cube], transparent = false;
  if (name === 'minecraft:barrier') {
    boxes = barriers ? [cube] : [];
    transparent = true;
  } else if (name.endsWith('_slab')) {
    const type = props.get('type');
    boxes = type === 'double' ? [cube] : [type === 'top' ? box(0, 8, 0, 16, 16, 16) : box(0, 0, 0, 16, 8, 16)];
  } else if (name.endsWith('_stairs')) {
    const top = props.get('half') === 'top', y = top ? 0 : 8, Y = top ? 8 : 16,
          form = props.get('shape') || 'straight';
    boxes = [top ? box(0, 8, 0, 16, 16, 16) : box(0, 0, 0, 16, 8, 16)];
    if (form.startsWith('outer_'))
      boxes.push(rotate(form.endsWith('left') ? box(0, y, 0, 8, Y, 8) : box(8, y, 0, 16, Y, 8), facing));
    else {
      boxes.push(rotate(box(0, y, 0, 16, Y, 8), facing));
      if (form.startsWith('inner_'))
        boxes.push(rotate(form.endsWith('left') ? box(0, y, 8, 8, Y, 16) : box(8, y, 8, 16, Y, 16), facing));
    }
  } else if (name.endsWith('_door')) {
    const turn = props.get('open') === 'true' ? (props.get('hinge') === 'right' ? -1 : 1) : 0;
    boxes = [rotate(box(0, 0, 13, 16, 16, 16), facing + turn)];
  } else if (name.endsWith('_button')) {
    const h = props.get('powered') === 'true' ? 1 : 2;
    const face = props.get('face');
    boxes = [rotate(
        face === 'floor'       ? box(5, 0, 6, 11, h, 10) :
            face === 'ceiling' ? box(5, 16 - h, 6, 11, 16, 10) :
                                 box(5, 6, 16 - h, 11, 10, 16),
        facing)];
  } else if (['minecraft:chest', 'minecraft:trapped_chest', 'minecraft:ender_chest'].includes(name)) {
    const type = props.get('type');
    boxes = [rotate(box(type === 'right' ? 0 : 1, 0, 1, type === 'left' ? 16 : 15, 14, 15), facing)];
  } else if (name.endsWith('glass') || name.endsWith('glass_pane')) {
    transparent = true;
    if (name.endsWith('_pane')) {
      boxes = [box(7, 0, 7, 9, 16, 9)];
      directions.forEach((side, i) => {
        if (props.get(side) === 'true') boxes.push(rotate(box(7, 0, 0, 9, 16, 7), i));
      });
    }
  }
  return {boxes, transparent, approximate: !mapped, barrier: name === 'minecraft:barrier'};
}
