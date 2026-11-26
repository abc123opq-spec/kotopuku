// 言語表とレベル表。言語を足すときはここに1行と data/<id>.json。
// badge はホームの文字札、native はその言語での名前。
export const LANGS = [
  { id: 'en', name: '英語', native: 'English', badge: 'En', speech: 'en-US', htmlLang: 'en', joiner: ' ', reading: false },
  { id: 'zh', name: '中国語', native: '中文', badge: '中', speech: 'zh-CN', htmlLang: 'zh-Hans', joiner: '', reading: true },
  { id: 'ko', name: '韓国語', native: '한국어', badge: '한', speech: 'ko-KR', htmlLang: 'ko', joiner: ' ', reading: true },
  { id: 'it', name: 'イタリア語', native: 'Italiano', badge: 'It', speech: 'it-IT', htmlLang: 'it', joiner: ' ', reading: false },
  { id: 'fr', name: 'フランス語', native: 'Français', badge: 'Fr', speech: 'fr-FR', htmlLang: 'fr', joiner: ' ', reading: false },
];

export const LEVELS = [
  { id: 'l1', name: '入門' },
  { id: 'l2', name: '初級' },
  { id: 'l3', name: '初中級' },
  { id: 'l4', name: '中級' },
  { id: 'l5', name: '中上級' },
];

export function getLang(id) {
  return LANGS.find((l) => l.id === id);
}
