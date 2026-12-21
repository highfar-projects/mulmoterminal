# MulmoTerminal launcher for Windows

MulmoTerminal をコンソール窓なしで起動し、Edge か Chrome のアプリ窓で開くランチャーです。
スタートメニューから起動でき、タスクトレイのアイコンで状態（橙=起動中 / 緑・青=動作中 / 赤=失敗）が分かります。
窓を閉じるとサーバーも止まります。休止・スリープから戻った直後と、画面がロックされている間は
窓が閉じたと判断しません（ロックを解除してからも 120 秒は待ちます）。

サーバーを動かす場所は次の 3 通りです。

| `-Runtime` | スタートメニューの名前 | 動かすサーバー |
| --- | --- | --- |
| `windows` | MulmoTerminal | Windows 側だけ |
| `wsl` | MulmoTerminal (WSL) | WSL2 の Linux 側だけ |
| `both` | MulmoTerminal (Windows + WSL) | 両方。Windows 側の窓 1 つで、WSL 側のセルも開ける（本家の remoteHosts 機能） |

`windows` と `both` では、スタートメニューにもう 1 つ「&lt;名前&gt; (更新して起動)」が入ります。

| ショートカット | Windows 側のサーバー |
| --- | --- |
| MulmoTerminal | 前回取ってきた版をそのまま起動する（数秒。ネットワークを使わない）。前回の版が無い初回だけ npx で取りにいく |
| MulmoTerminal (更新して起動) | npx で最新版を取ってきて起動する。失敗したとき・15 分で終わらないときは、前回の版で起動し直す |

- 前回の版は、npx が取ってきて置いた npm のキャッシュ（`%LOCALAPPDATA%\npm-cache\_npx\<hash>\node_modules\mulmoterminal`）です。
  更新は毎回、`%LOCALAPPDATA%\MulmoTerminalLauncher\npx-cache\<日時>` という新しいキャッシュに取ってきます
  （`npm_config_cache` をその間だけ差し替える）。動いている版のフォルダは、サーバーや tmux・セルのシェルが
  カレントディレクトリにしていて、Windows では npx がそれをリネームできず `EBUSY`（-4082）で更新が失敗するためです。
  普段の起動は、既定のキャッシュとこのフォルダのうち一番新しい版を使い、使わなくなった古いものは起動のたびに消します。
  代わりに、更新は依存パッケージも含めて取り直すので、以前より時間がかかります。
- ブラウザの「Restart MulmoTerminal」は、これまでどおり最新版を取りにいきます（失敗したら前回の版に戻ります）。
- WSL 側は、どちらのショートカットでも毎回 npx で取りにいきます。
- GitHub からの取得が遅い・切れる日でも、普段のショートカットは影響を受けません。

## 入れる・更新する

入れ方は 2 通りです（`-Runtime` は上の表から選ぶ）。どちらの方法でも、ファイルは `%LOCALAPPDATA%\MulmoTerminalLauncher`
に入り、スタートメニューに登録されます。右クリックの「タスクバーにピン留め」も使えます。
個別の設定 `launcher.config.json` は、どちらで更新しても上書きしません。動いているランチャーは、次に起動したときから新しい版になります。

### GitHub から直接実行する

PowerShell で次の 1 行を実行します。

```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/highfar-projects/mulmoterminal/main/tools/windows-launcher/install.ps1))) -Runtime both
```

- 一時フォルダにファイルを取ってきて登録し、一時フォルダは消します。
- **更新も同じ 1 行**です。
- 特定のブランチやタグから入れるときは `-Ref <ブランチ名>` を足します。

### ダウンロードしてから実行する

次の 3 つのファイルを、同じフォルダに保存します。

- [`mulmoterminal-launcher.ps1`](https://raw.githubusercontent.com/highfar-projects/mulmoterminal/main/tools/windows-launcher/mulmoterminal-launcher.ps1) — ランチャー本体
- [`ensure-peer.mjs`](https://raw.githubusercontent.com/highfar-projects/mulmoterminal/main/tools/windows-launcher/ensure-peer.mjs) — `both` で `remoteHosts` に WSL 側を足すのに使う
- [`launcher.config.example.json`](https://raw.githubusercontent.com/highfar-projects/mulmoterminal/main/tools/windows-launcher/launcher.config.example.json) — 設定ファイルの見本

リポジトリを clone してあるか、GitHub の **Code → Download ZIP** で取って展開したなら、`tools\windows-launcher` フォルダにそろっています。

そのフォルダで PowerShell を開き、次を実行します。

```powershell
powershell -ExecutionPolicy Bypass -File .\mulmoterminal-launcher.ps1 -Install -Runtime both
```

- **更新するときは、もう一度ダウンロードして同じコマンド**を実行します。
- `mulmoterminal-launcher.ps1` は**そのまま保存**してください。エディタで開いて保存し直し、BOM が外れると、
  Windows PowerShell 5.1 が正しく読めなくなります（[編集するとき](#編集するとき)）。
- ブラウザで保存すると「インターネットから来たファイル」の印が付きますが、`-ExecutionPolicy Bypass` で実行するので
  そのまま動きます。スタートメニューのショートカットも同じ指定で起動します。

ショートカットが指すのは `%LOCALAPPDATA%` のコピーです。ダウンロードしたフォルダや、リポジトリでブランチを切り替えても、
普段使いのランチャーは `-Install` し直すまで変わりません。ダウンロードしたフォルダは、登録が済めば消してかまいません。

## 自分の環境に合わせる

既定値は誰が使っても動く値です。変えたいものだけを `%LOCALAPPDATA%\MulmoTerminalLauncher\launcher.config.json` に書きます
（見本: 同じフォルダの `launcher.config.example.json`）。

```json
{
  "DefaultRuntime": "both",
  "WorkDir": "%USERPROFILE%\\workspace",
  "NodeVersion": "24.21.0"
}
```

| キー | 既定値 | 意味 |
| --- | --- | --- |
| `Package` | `github:highfar-projects/mulmoterminal` | npx で起動するもの。本家は `mulmoterminal`。展開済みのフォルダのフルパスを書くと、Windows 側はいつもその `bin\mulmoterminal.js` を node で直接動かす（版を固定したいとき用。「更新して起動」も Restart も更新しない） |
| `DefaultRuntime` | `windows` | `-Runtime` を付けずに起動・登録したときの動かし方 |
| `Browser` | `edge` | `edge` または `chrome` |
| `BrowserPath` | 空（自動で探す） | 見つからないときだけ exe のフルパス |
| `UseDedicatedProfile` | `false` | `true` で普段のブラウザのプロファイルと分けて開く |
| `BrowserProfile` | 空（ブラウザ任せ） | 開くプロファイル。表示名（例: `仕事`）かフォルダ名（例: `Profile 1`）。一覧は `-ShowConfig` で出る |
| `StopWithWindow` | `true` | 窓を閉じたらサーバーも止める |
| `Port` | `34568` | Windows 側のポート |
| `WorkDir` | 空（ユーザーフォルダ） | Windows 側の作業フォルダ（`--cwd`） |
| `NodeVersion` | 空（PATH の npx） | Volta で使う Node のバージョン |
| `WslPort` | `34567` | WSL 側のポート。`both` では `Port` と別にする |
| `WslDistro` | 空（既定のディストリビューション） | `wsl -l -v` で確認できる名前 |
| `WslWorkDir` | `~` | WSL 側の作業フォルダ。無ければ作る |
| `WslNodeVersion` | 空（ログインシェルの npx） | WSL 側の Volta で使う Node のバージョン |
| `EnsurePeer` | `true` | `both` のとき、`~/.mulmoterminal/config.json` の `remoteHosts` に WSL 側が無ければ足す（以前の版が書いた `peers` は使われなくなったので、消してかまいません） |
| `PeerId` / `PeerLabel` | `wsl` / `WSL` | その remoteHosts の項目の id と、画面に出る名前 |

- 文字列の値では `%USERPROFILE%` のような環境変数が展開されます。
- JSON にはコメントを書けません（Windows PowerShell 5.1 が読めないため）。
- 知らないキーや型の違う値があると、起動せずにどこが違うかを知らせます。黙って無視はしません。
- 設定が効いているかは次で確かめられます（既定値に `launcher.config.json` を重ねた結果を表示します）。

```powershell
powershell -ExecutionPolicy Bypass -File "$env:LOCALAPPDATA\MulmoTerminalLauncher\mulmoterminal-launcher.ps1" -ShowConfig
```

## 消す

```powershell
powershell -ExecutionPolicy Bypass -File "$env:LOCALAPPDATA\MulmoTerminalLauncher\mulmoterminal-launcher.ps1" -Uninstall
```

スタートメニューのショートカット（3 つと、それぞれの「(更新して起動)」）を消します。`%LOCALAPPDATA%\MulmoTerminalLauncher` のフォルダ（設定とログ）は残るので、
要らなければ手で消してください。

## 困ったとき

- トレイのアイコンを右クリック →「ログを開く」で、`launcher.log`（起動・休止からの復帰・画面のロックと解除・止めた理由）と
  サーバーのログが開きます。
- フォーク版を GitHub から入れるには npm 11 以上が要ります（Volta 既定の npm 10.2.1 では入りません）。

## 編集するとき

`mulmoterminal-launcher.ps1` は **UTF-8（BOM 付き）** のまま保存してください。Windows PowerShell 5.1 は BOM の無い UTF-8 を
Shift_JIS として読み、日本語の直後の行を黙って実行しなくなります（`.editorconfig` で指定済み、`-Install` もコピー先に BOM を付け直します）。
編集したら構文を確かめます。

```powershell
$e = $null; [void][System.Management.Automation.Language.Parser]::ParseFile("$PWD\tools\windows-launcher\mulmoterminal-launcher.ps1", [ref]$null, [ref]$e); $e
```
