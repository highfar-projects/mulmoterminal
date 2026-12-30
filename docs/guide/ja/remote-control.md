---
title: スマホから全部のセルに指示する — Remote Control の窓口セル
layout: default
parent: ターミナル周り
grand_parent: 日本語
nav_order: 11
description: setup-token のトークンで動かしたまま、/login で動く「窓口」のセルを 1 つ作り、Claude のアプリから Remote Control でつなぎます。窓口からほかのセルへ、WSL のセルも含めて指示を送る設定（clone-ask と remotes）を説明します。
---

# スマホから全部のセルに指示する
{: .no_toc }

- TOC
{:toc}

このページは**このフォーク**（`highfar-projects/mulmoterminal`）についての説明です。セルからセルへ依頼を送る仕組みは、本家にはありません。

2026 年 12 月 30 日に、Windows の窓口と WSL の devcontainer のセルで通して試しました。スマホから頼んだ質問が WSL のセルに届き、
約 25 秒で窓口が返事の要約を返し、スマホに表示されました。

## しくみ

Claude Code の [Remote Control](https://code.claude.com/docs/en/remote-control) を使うと、PC で動いている会話を
スマホの Claude アプリや claude.ai/code から操作できます。ただし、`claude setup-token` で作ったトークンでは
使えません。`/login` でのログインが必要です。

そこで、`/login` で動くセルを 1 つだけ作って**窓口**にします。ほかのセルは、これまでどおり
[トークンの切り替え](token-rotation.html)で動かします。

```
スマホの Claude アプリ ──Remote Control──► 窓口のセル（/login）
                                             │ clone-ask
                                             ├──► Windows のセル（setup-token）
                                             └──► WSL のセル（setup-token）… remotes が中継
```

| 仕組み | 役割 | 設定する場所（Windows 側） |
| --- | --- | --- |
| Remote Control | スマホから窓口のセルを操作する | `~/.mulmoterminal/config.json` の `customAgents` |
| `clone-ask` | 窓口からほかのセルに依頼し、返事を受け取る | `~/.mulmoterminal/external-ask.json` とスキル |
| `remotes` | `clone-ask` の相手に WSL のセルを加える | 同じ `external-ask.json` |

## 1. 窓口のセルを用意する

PowerShell で、`/login` のログインがあることを確かめます。

```powershell
claude auth status
```

`"loggedIn": true` と `"authMethod": "claude.ai"` が出れば使えます。出なければ `claude auth login` でログインします。

次に、**設定 → モデルとバックエンド** でカスタムエージェントを追加します。`config.json` に書くなら次の形です。

```json
"customAgents": [
  { "id": "remote", "label": "Claude (Remote)", "agent": "claude", "command": "claude --remote-control madoguchi" }
]
```

- `madoguchi` は、アプリの一覧に出る名前です。好きな名前に変えられます。
- カスタムエージェントのセルはトークンの切り替えの対象外なので、`/login` のアカウントで動きます。

## 2. ほかのセルへ依頼できるようにする

Windows 側の `~/.mulmoterminal/external-ask.json` に、依頼してよいフォルダを書きます。その下のフォルダも含みます。

```json
{ "enabled": true, "allowDirs": ["C:/Users/you/workspace"], "label": "edgar" }
```

リポジトリのフォルダで、Git Bash から `clone-ask` のスキルを入れます。

```bash
mkdir -p ~/.claude/skills/clone-ask
cp tools/clone-ask/SKILL.md scripts/external-ask.mjs ~/.claude/skills/clone-ask/
```

どちらかのファイルが新しくなったら、もう一度コピーします。

## 3. WSL のセルも相手に加える（`remotes`） {#remotes}

WSL のセルを使わないなら、この節は飛ばしてください。[Windows と WSL2 を 1 つの窓で](windows-wsl.html)使っていて、
`config.json` の `remoteHosts` に `wsl` があることが前提です。

まず WSL 側の `~/.mulmoterminal/external-ask.json` に、WSL のパスで書きます。

```json
{ "enabled": true, "allowDirs": ["/home/you/workspace"], "label": "edgar" }
```

依頼を受け付けるための合言葉（トークン）は、サーバーごとに別です。WSL 側のトークンを Windows 側の `remotes` に書くと、
Windows のサーバーが WSL への依頼を中継します。Windows の PowerShell で次を実行すると、トークンを画面に出さずに書けます。

```powershell
$file = "$HOME\.mulmoterminal\external-ask.json"
$ask = Get-Content $file -Raw -Encoding UTF8 | ConvertFrom-Json
$token = (wsl.exe -e bash -lc 'cat ~/.mulmoterminal/external-ask-token').Trim()
$ask | Add-Member -Force -NotePropertyName remotes -NotePropertyValue @(@{ host = 'wsl'; token = $token })
[IO.File]::WriteAllText($file, ($ask | ConvertTo-Json -Depth 5))
```

- `external-ask-token` がないと言われたら、WSL 側の MulmoTerminal を再起動してから、もう一度実行します。
- `host` は `remoteHosts` の `id` です。
- **このファイルにはトークンが入ります。** 人に見せたり、リポジトリに入れたりしないでください。
- WSL のどのフォルダに依頼できるかは、WSL 側の `allowDirs` で決まります。
- `remotes` は `clone-ask` のための設定です。Remote Control は WSL 側には要りません。

`external-ask.json` は依頼のたびに読み直されるので、変えてもサーバーの再起動は要りません。

### トークンを作り直す {#new-token}

トークンを人に見せてしまったときなどは、作り直します。サーバーの再起動は要りません。

1. WSL の端末で次を実行します。古いトークンは、その場で使えなくなります。

   ```bash
   (umask 077; f=~/.mulmoterminal/external-ask-token; openssl rand -hex 32 > "$f.new" && mv "$f.new" "$f")
   ```

2. Windows の PowerShell で、[`remotes` を書くコマンド](#remotes)をもう一度実行します。
3. WSL の devcontainer のセルを、1 つずつ **道具 → エージェントを再起動** で起動し直します。作業中なら中断されるので、待機中に行います。

3 をしないと、そのセルは**起動したときの古いトークンを持ったまま**です。依頼を受けて返事をすることはできますが、自分からほかのセルに
依頼すると `401 unauthorized` で断られます。セルは tmux の中で動き続けるので、MulmoTerminal の再起動やセルの開き直しでは
直りません。devcontainer を使わないセルは、トークンを毎回ファイルから読むので、そのままで使えます。

## 4. つないで確かめる

1. MulmoTerminal のページを再読み込みし、空のセルで作業フォルダを選びます。devcontainer を使わないフォルダにしてください。
2. Agent Picker で **Claude (Remote)** を選んで起動します。セルに `/remote-control is active` と出れば、つなげる状態です。
3. スマホの Claude アプリか claude.ai/code の一覧で、`madoguchi` を開きます。
4. 「clone-ask で、開いているセルの一覧を見せて」と送ります。

窓口自身とほかのセルが並べば、つながっています。`remotes` を設定したなら、`/home/…` のセルも出ます。

続けて、待機中のセルを 1 つ選んで頼みます。フォルダ名で指定できます。

> clone-ask で TimeRecorder のセルに今の作業状況を聞いて、返事を要約してください。

窓口が `clone-ask` を実行し、相手の返事の要約がスマホに出れば完成です。

## 知っておくこと

- **窓口の使用量は `/login` のアカウントから引かれます。** 上限に達しても、別の契約には移りません。重い作業はほかのセルに頼み、窓口は中継に使います。
- **窓口を操作できる人は、`allowDirs` の中のセルに指示できます。** 依頼してよいフォルダだけを書いてください。
- 窓口は 1 つだけ開きます。いくつも開くと、同じ名前が一覧に並びます。
- 窓口のセルを閉じるか、PC を止めるかスリープさせると、スマホからは操作できません。
- 窓口のセルを同じ会話で起動し直すと、Remote Control も自動で有効になります。
- 作業中のセル、質問や許可の確認が出ているセル、起動画面のセルには送れません。断られた理由が窓口に出ます。

## うまくいかないとき

| 見えていること | すること |
| --- | --- |
| Agent Picker に Claude (Remote) が出ない | ページを再読み込みします。それでも出なければ、`agent` が `"claude"` になっているか確かめます |
| セルは動くが、アプリの一覧に出ない | セルで `/remote-control` を実行し、出た文面を読みます |
| full-scope のログインが必要、と出る | setup-token のトークンで動いています。Agent Picker で Claude (Remote) を選んだか、`CLAUDE_CODE_OAUTH_TOKEN` が Windows の環境変数に残っていないかを確かめます |
| 一覧に WSL のセルが出ず、`wsl` の問題が表示される | WSL 側のサーバーが動いているか、WSL 側の `enabled` が `true` かを確かめます。トークンを作り直したあとなら、[`remotes` のコマンド](#remotes)をもう一度実行します |
| 一覧に WSL のセルも、問題の表示も出ない | Windows 側の `external-ask.json` に `remotes` がありません |
| WSL の devcontainer のセルから依頼すると `401 unauthorized` になる | そのセルで **道具 → エージェントを再起動** を選びます（[トークンを作り直す](#new-token)） |
| `target-not-allowed` と断られる | そのセルが動いている側の `allowDirs` に、フォルダを足します |
| `startup-screen` と断られる | そのセルを開き、フォルダの信頼の確認かログインを済ませます |
| 答えたはずなのに `pending` のまま | devcontainer のセルなら、そのセルが動いている側の MulmoTerminal を更新します（[#115](https://github.com/highfar-projects/mulmoterminal/pull/115) で直りました） |

## もっと詳しく

- [`tools/clone-ask/`](https://github.com/highfar-projects/mulmoterminal/tree/main/tools/clone-ask) — スキルの導入と制限
- [`plans/feat-external-ask.md`](https://github.com/highfar-projects/mulmoterminal/blob/main/plans/feat-external-ask.md) — 依頼と `remotes` の仕様
- [カスタムエージェント](config.html#custom-agents) — 書式
