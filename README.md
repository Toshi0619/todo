# Todo

シンプルな Todo 管理 Web アプリ。Node.js (>=18) のみで動き、依存パッケージ・ビルド不要。

## 使い方

```sh
npm start        # http://localhost:3001
npm run dev      # ファイル変更で自動再起動
npm test         # API テスト（node:test）
```

環境変数:

- `PORT` — ポート番号（デフォルト `3001`）
- `DATA_FILE` — 保存先の JSON ファイル（デフォルト `data/todos.json`、Git 管理外）

## GitHub Pages 版

https://toshi0619.github.io/todo/

`main` に push すると `.github/workflows/pages.yml` がテストを実行し、通れば `public/` を GitHub Pages にデプロイする。

Pages にはサーバーが無いので、フロントエンドは起動時に `/api/todos` を確認し、API が無ければ（404）データをブラウザの `localStorage`（キー `todo:items`）に保存する。この場合、データは端末・ブラウザごとに別になる。

## 機能

- Todo の追加（期限は任意）、完了切り替え、編集（ダブルクリック or ✎）、削除
- 「すべて / 未完了 / 完了」のフィルタ（URL ハッシュ `#active` `#done`）
- 並び順: 未完了 → 期限が近い順（期限なしは後ろ）→ 作成順
- 期限切れ・今日・明日の Todo を色で強調
- 完了済みの一括削除
- ダークモード対応、スマホ幅対応

## 構成

- `server.js` — HTTP サーバー（API + `public/` の静的配信）
- `lib/store.js` — JSON ファイルへの保存。操作を直列化し、一時ファイル → rename で書き込む
- `public/` — フロントエンド（素の HTML/CSS/JS）
- `test/` — API テスト

## API

| メソッド | パス | 内容 |
| --- | --- | --- |
| GET | `/api/todos` | 一覧 |
| POST | `/api/todos` | 追加 `{ title, due? }` |
| PATCH | `/api/todos/:id` | 更新 `{ title?, done?, due? }` |
| DELETE | `/api/todos/:id` | 削除 |
| DELETE | `/api/todos?done=true` | 完了済みを一括削除 |

`due` は `YYYY-MM-DD` または `null`。
