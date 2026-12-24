# やまがたの部屋

3D の部屋と CTF のサイトです。作り直している途中の仮の README です。

- 設計と指示はやまがた、実装は AI（Claude Code）が行っています。
- ビルドなし・npm なし・CDN なし。静的ファイルだけで動きます。
- 普段は 2D 版（見取り図と作品一覧）です。`?view=3d` を付けたときだけ 3D 版を読み込みます（視点は固定。部屋全体が1画面に収まる）。
- 3D 版の操作: 物にマウスを乗せると光って名札が出て、クリックで紹介パネルが開きます。画面下の「部屋の物」の一覧（Tab・Enter）からも開けます。
- ライセンス: MIT（`LICENSE`）。`assets/vendor/three/` の中身は Three.js の MIT ライセンスに従います。

## 同梱しているもの（`assets/vendor/three/`）

| ファイル | 元 |
|---|---|
| `three.module.min.js`、`three.core.min.js` | npm パッケージ `three` 0.185.1 の `build/`（無改変） |
| `LICENSE` | 同 `LICENSE`（MIT） |

- 入手元: https://registry.npmjs.org/three/-/three-0.185.1.tgz（公式の配布物。npm の整合性ハッシュ sha512 と一致することを確認して取得）。プロジェクトでは npm を使わず、取り出した 3 ファイルをそのまま置いています。視点を動かさないため、`OrbitControls.js` は使いません（読み込みも同梱もしません）。
- 版を 0.188.0（最新）にしていない理由: 0.186.0 以降の配布物には圧縮版（`*.min.js`）が入っておらず、圧縮されていない版（約 2.1MB）を置くと 3D 版の転送量が 400KB を超えるため。圧縮版が入っている最新の版が 0.185.1。
- `three.module.min.js` は `three.core.min.js` を同じ場所から読み込みます。3D 版の `room3d.js` は `three` を読み込むため、`index.html` のインポートマップで `three` を `three.module.min.js` に対応づけています。
- インポートマップは HTML に直接書いており、CSP（`script-src`）にそのハッシュ値を入れて許可しています。`unsafe-inline` は使っていません。インポートマップを書き換えたら、CSP のハッシュ値も更新が必要です。
