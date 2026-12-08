// SKIDFIRE - everything in here that somebody else made. Keep this the same as docs/ASSETS.md.
const CC0 = ['CC0 1.0', 'https://creativecommons.org/publicdomain/zero/1.0/'];
const ph = (name, by, id) => ({ name, by, link: 'https://polyhaven.com/a/' + id, licence: CC0 });
export const CREDITS = [
  { title: 'Surfaces and sky, from Poly Haven', list: [
    ph('Concrete Wall 007', 'Dario Barresi, Rico Cilliers, Charlotte Baglioni', 'concrete_wall_007'),
    ph('Concrete Layers 02', 'Rob Tuytel', 'concrete_layers_02'),
    ph('Concrete Floor Worn 001', 'Dimitrios Savva, Rico Cilliers', 'concrete_floor_worn_001'),
    ph('Gravel Concrete 03', 'Charlotte Baglioni', 'gravel_concrete_03'),
    ph('Dirty Concrete', 'Rob Tuytel', 'dirty_concrete'),
    ph('Painted Plaster Wall', 'Amal Kumar', 'painted_plaster_wall'),
    ph('Container Side', 'Dimitrios Savva', 'container_side'),
    ph('Metal Plate', 'Rob Tuytel', 'metal_plate'),
    ph('Wood Planks', 'Amal Kumar', 'wood_planks'),
    ph('Kloofendal 48d Partly Cloudy (Pure Sky)', 'Greg Zaal, Jarod Guest', 'kloofendal_48d_partly_cloudy_puresky'),
  ] },
  { title: 'Code and lettering', list: [
    { name: 'three.js', by: 'three.js authors', link: 'https://threejs.org', licence: ['MIT', 'https://github.com/mrdoob/three.js/blob/dev/LICENSE'] },
    { name: 'Barlow Condensed', by: 'Jeremy Tribby (The Barlow Project Authors)', link: 'https://fonts.google.com/specimen/Barlow+Condensed', licence: ['SIL OFL 1.1', 'https://openfontlicense.org'] },
  ] },
];
export const OWN = 'The map, rifle, knife, gloves, practice targets and sounds were made for Skidfire.';
