// 作品データ（data/works.json）の読み込み。表示は別のモジュールが担当する。
export async function loadWorks() {
  const res = await fetch('/data/works.json');
  if (!res.ok) throw new Error('works.json の取得に失敗しました: ' + res.status);
  const data = await res.json();
  return data.works;
}
