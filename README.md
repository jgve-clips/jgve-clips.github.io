# JGVE Clips

JGVEメンバーのTwitchクリップを毎日集めて公開するサイトです。
更新は GitHub が毎日4:23（日本時間）ごろに自動で行います。PCは不要です。

## 最初の設定

1. **Twitch**: https://dev.twitch.tv/console/apps で「アプリケーションを登録」
   - 名前: 好きな名前（例: jgve-clips-site）
   - OAuthのリダイレクトURL: `http://localhost`
   - カテゴリー: Website Integration / クライアントのタイプ: 機密保持
   - 「クライアントID」と「クライアントの秘密情報」を控える（他の人に見せない）
2. **GitHub**: 無料の組織 `jgve-clips` を作り、その中に `jgve-clips.github.io` という
   リポジトリを **Public**、「Add a README file」オンで作る
3. リポジトリの **Settings → Pages → Source** を「GitHub Actions」にする
4. **Settings → Secrets and variables → Actions → New repository secret** で2つ登録
   - `TWITCH_CLIENT_ID`
   - `TWITCH_CLIENT_SECRET`
5. **Add file → Upload files** に、このフォルダの**中身すべて**をドラッグして Commit
   - `.github` フォルダも忘れずに。Actions タブに「Update clips」が出なければ、
     Add file → Create new file で名前を `.github/workflows/update.yml` とし、中身を貼り付ける
6. Actions タブの「Update clips」が緑になれば https://jgve-clips.github.io/ で公開されています

## 日々の管理（GitHub上で鉛筆ボタンから編集。保存すると自動で反映）

| したいこと | 編集する場所 |
|---|---|
| クリップを隠す | `config/hidden.json` の `clips` にクリップIDを足す |
| メンバーを一時的に外す | `config/hidden.json` の `members` にTwitchのログイン名 |
| 特定の作成者・単語を含むものを隠す | 同じく `creators` / `title_words` |
| 分類を手で直す | `config/tags.json` に `{"クリップID": ["sing","collab"]}` |
| 加入・卒業、色、紹介文 | `config/members.json` |
| 画像の差し替え | `site/assets/members/ログイン名.png` を置く（公式サイトの画像より優先） |
| 絞り込みのミニキャラ | `site/assets/chibi/ログイン名.png` を置く（ない人は公式サイトの集合画像から切り出し） |

- クリップIDは、クリップURLの `/clip/` より後ろの部分です。
- 分類: `talk` `game` `sing` `art` `food` `collab`
- 今すぐ更新: Actions → Update clips → Run workflow

## 知っておくこと

- 途中で失敗した日は公開せず、前日のサイトがそのまま残ります。GitHubからメールが届きます。
- メンバーがTwitchの名前を変えると止まります。`members.json` の `login` を直してください。
- 1人あたりの掲載は最大1,200本（再生数の上位700本と新着500本）。`collect.py` の `KEEP_TOP` `KEEP_NEW` で変更できます。
- Twitchで削除されたクリップは、次の更新で消えます。
- `history.csv` は週ごとのクリップ数の記録で、自動で増えます。
