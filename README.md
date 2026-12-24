# やまがたの部屋

3D の部屋と CTF のサイトです。部屋の物から、作ったものの紹介が開きます。

- 設計と判断はやまがた、実装は AI（Claude Code）が行っています。
- ビルドなし・npm なし・CDN なし・アクセス解析なし。静的ファイルだけで動きます。

## 2D 版と 3D 版

次を全部満たすときだけ 3D 版、それ以外は 2D 版（見取り図と作品一覧）です。ブラウザ名では判定しません。

- 細かく指せる入力（`pointer: fine`）
- 画面の幅が 900px 以上
- WebGL2 が使える
- 3D の起動中にエラーが出ない（出たら自動で 2D 版に切り替わる）

`?view=2d` / `?view=3d` で判定を無視して版を指定できます（`?view=3d` でも 3D が動かない環境では 2D 版になります）。画面右上の「2D/3D切替」ボタンは、`?view=` を付けて開き直します（開いている `#/works/...` は引き継ぎます。切り替えの記憶はしません）。2D 版では Three.js を読み込みません。

## 構成

| 場所 | 内容 |
|---|---|
| `index.html` | 入口。CSP とインポートマップ（`three` の場所）を持つ |
| `404.html` | 見つからないときの画面（「部屋へ戻る」） |
| `privacy.html` | 別アプリのプライバシーポリシー（この作り直しでは変更しない） |
| `data/works.json` | 作品データ（3 件） |
| `assets/js/app.js` | 版の判定、URL（`#`）による切り替え |
| `assets/js/room.js` | 部屋の部品データ（2D・3D 共通） |
| `assets/js/flat2d/` | 2D 版 |
| `assets/js/room3d/` | 3D 版（視点は固定） |
| `assets/js/panel.js` | 紹介パネル（2D・3D 共通。`#/works/<id>`、`#/about`） |
| `assets/css/` | スタイル |
| `assets/vendor/three/` | Three.js（下記） |

works.json の文章は、必ず文字として画面に入れます（HTML としては解釈しません）。

## 作品の足し方

`data/works.json` の `works` に 1 件足します。既存の 1 件と同じ項目（`id`、`title`、`status`、`order`、`summary` など）を持たせてください。`status` は `public` / `private` / `wip`。公開しない作品は `links` を空にし、`privateReason` に理由を書きます（内部の情報は書かない）。

- 2D 版の「作品一覧」と、`#/works/<id>` の紹介パネルには、足すだけで出ます。
- 部屋の物から開くには、`assets/js/room.js` の `OBJECTS` に `target: '/works/<id>'` を持つ物が要ります（今は 3 つの物が各作品に結び付いています）。

## 手元での見方

このフォルダで簡易サーバーを起動し、ブラウザで開きます（`file://` では `fetch` が動きません）。

```
python3 -m http.server 8000 --bind 127.0.0.1
```

- `--bind 127.0.0.1` は、自分のマシンからだけ接続できるようにします。
- 2D 版: http://127.0.0.1:8000/ / 3D 版: http://127.0.0.1:8000/?view=3d

ファイルの参照は `/` から始まる絶対パスなので、サイトのルートで配信する必要があります。

## ライセンス

MIT（`LICENSE`）。`assets/vendor/three/` の中身は Three.js の MIT ライセンスに従います。

## 同梱しているもの（`assets/vendor/three/`）

| ファイル | 元 |
|---|---|
| `three.module.min.js`、`three.core.min.js` | npm パッケージ `three` 0.185.1 の `build/`（無改変） |
| `LICENSE` | 同 `LICENSE`（MIT） |

- 入手元: https://registry.npmjs.org/three/-/three-0.185.1.tgz（公式の配布物。npm の整合性ハッシュ sha512 と一致することを確認して取得）。プロジェクトでは npm を使わず、取り出した 3 ファイルをそのまま置いています。視点を動かさないため、`OrbitControls.js` は使いません（読み込みも同梱もしません）。
- 版を 0.188.0（最新）にしていない理由: 0.186.0 以降の配布物には圧縮版（`*.min.js`）が入っておらず、圧縮されていない版（約 2.1MB）を置くと 3D 版の転送量が 400KB を超えるため。圧縮版が入っている最新の版が 0.185.1。
- `three.module.min.js` は `three.core.min.js` を同じ場所から読み込みます。3D 版の `room3d.js` は `three` を読み込むため、`index.html` のインポートマップで `three` を `three.module.min.js` に対応づけています。
- インポートマップは HTML に直接書いており、CSP（`script-src`）にそのハッシュ値を入れて許可しています。`unsafe-inline` は使っていません。インポートマップを書き換えたら、CSP のハッシュ値も更新が必要です。
