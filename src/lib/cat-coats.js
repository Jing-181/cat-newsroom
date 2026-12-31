// 头像、选择器和岛上模型共用配色。左右额毛分开，三花的花纹会延续到耳朵和前爪。
export const CAT_COATS = [
  { id: 'orange', name: '橘猫', left: '#ffa02d', right: '#ffa02d', stripe: '#e87429',
    light: '#fffdf6', tail: '#ffa02d', tip: '#fff5db', ear: '#ff8b87', whisker: '#783f35', scarf: '#18bca4' },
  { id: 'tuxedo', name: '奶牛猫', left: '#34333f', right: '#34333f', stripe: '#34333f',
    light: '#fffdf6', tail: '#34333f', tip: '#fffdf6', ear: '#ff9a99', whisker: '#4a4048', scarf: '#ff7a6e' },
  { id: 'blue', name: '蓝灰猫', left: '#8395ad', right: '#8395ad', stripe: '#506786',
    light: '#e2eaf5', tail: '#8395ad', tip: '#f5f7fa', ear: '#e7a2a0', whisker: '#526273', scarf: '#ffbb42' },
  { id: 'calico', name: '三花猫', left: '#f79433', right: '#403d49', stripe: '#f79433',
    light: '#fffdf6', tail: '#403d49', tip: '#fffdf6', ear: '#f3a09b', whisker: '#6d4a40', scarf: '#18bca4' },
];

// 兼容旧的偏好记录和已下架的毛色。
export function catCoat(id) {
  return CAT_COATS.find(coat => coat.id === id) || CAT_COATS[0];
}
