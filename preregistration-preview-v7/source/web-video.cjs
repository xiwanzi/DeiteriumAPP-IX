'use strict';
// Dimensions refer to delivery MP4s only. The stage, YSM cues and stills
// keep using the original production coordinate system.
const profiles = {};
function clip(names, width, height, quality, gop, bframes = 0, zones = '') {
  for (const name of names.split(' ')) profiles[name] = {width, height, quality, gop, bframes, zones};
}
clip('reconstruction', 1920, 1080, 24, 96, 3);
// Each 20-frame range starts with an IDR. Scrubbing still presents every
// source frame and retains at most two five-frame decode windows.
clip('passage sluice', 1920, 1080, 26.5, 20);
clip('transfer', 1920, 1080, 25, 20);
clip('lift-tall', 1008, 1792, 25, 20);
clip('liftoff', 1920, 1080, 26, 20);
clip('liftoff-tall', 900, 1600, 24.5, 20);
// x264 zones use inclusive 48 fps frame numbers. Give the water and
// fishing line more bits where they break up, keeping the same seek points.
clip('canal', 1920, 1080, 25, 20, 0, '0,49,b=1.15/120,159,b=1.15/240,335,b=1.15');
clip('canal-tall', 900, 1600, 21.5, 20, 0, '0,159,b=1.12');
clip('contest dominion hotspot', 1600, 900, 25, 60, 3);
clip('contest-tall dominion-tall hotspot-tall', 864, 1152, 25, 60, 3);
clip('ark', 1600, 900, 26, 48, 3);
// Short inspection shots can be dragged freely in either direction.
clip('printstream', 1920, 960, 23.5, 1);
clip('pearlescent', 1920, 960, 23.5, 5);
module.exports = profiles;
