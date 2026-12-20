// Esri's canvas separates geographic features and labels into two layers.
const canvas = 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray';
export const minimalMap = {
  id: 'positron',
  key: 'map.minimal',
  url: `${canvas}_Base/MapServer/tile/{z}/{y}/{x}`,
  referenceUrl: `${canvas}_Reference/MapServer/tile/{z}/{y}/{x}`,
  maxZoom: 16,
  attribution: '© Esri',
};
