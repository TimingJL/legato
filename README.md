# Legato

**在網頁上看譜、改譜、分聲部練習。** 給詩班、樂團和每一個想練好自己那一部的人。

打開就有五線譜：按播放，正在唱的音會一個一個亮起來；只聽自己的聲部、選一段反覆練、調慢速度、轉調都只要點一下。想改譜，直接在譜上點音符按數字就好。所有資料都存在自己的瀏覽器裡，不用註冊。

**👉 直接打開：[legato.taiming.me](https://legato.taiming.me)**

![播放中：四個聲部正在唱的音一起亮起](docs/screenshots/playing.png)

## 功能

### 分聲部練習

播放時，正在唱的音和歌詞會亮起來，每個聲部各自標示：長音會一直亮到唱完，休息的聲部也看得到自己數到哪裡。

- **選一段反覆練**：點一個音設起點，按住 Shift 再點另一個音，就會選取一段小節（藍色）。可以選「循環播放」或「播放一次」。手機上按「選取範圍」再點結束的音。
- **只聽自己的聲部**：上方「練習設定」→ 聲部，有「只聽這部」「靜音」「加強這部」和音量。沒在聽的聲部會變淡，眼睛跟著耳朵走。
- **練習速度**、**轉調**（選調或按 ♭ ♯），不會改到原本的譜。
- **節拍器**：可以跟著譜一起打拍（「播放打拍」），也可以單獨開一個節拍器練習。

![選取第 2–3 小節循環播放](docs/screenshots/range.png)

![只聽 Alto：其他聲部變淡](docs/screenshots/practice.png)

### 在譜上直接編輯

按譜右上方的「✎ 編輯」，點一個音就能改，用數字 1–7 代表 C D E F G A B，不需要學任何寫法。

![譜面編輯：選中的音，以及 Google 文件風格的工具列](docs/screenshots/edit.png)

| 按鍵 | 作用 |
|---|---|
| `1`–`7` | 把選中的音改成 C D E F G A B（固定唱名，1 = C、4 = F，不管什麼調；照調號升降），然後自動跳到下一個音，可以一路打下去。⌨ 選單可以改成首調（1 = 該調的 Do） |
| `0` | 改成休止符 |
| `+` | 在後面新增一個音（虛線空位），再按數字決定音高 |
| `↑` `↓` | 升降半音 |
| `⌘/Ctrl` + `↑` `↓` | 升降八度 |
| `←` `→` | 上一個／下一個音 |
| `Alt` + `↑` `↓` | 換聲部 |
| `W` `H` `Q` `E` `S` | 全音符、二分、四分、八分、十六分音符 |
| `.` `-` | 附點、連結線 |
| `Backspace` | 往前刪（變成休止符，小節拍數不變；連按一直往前） |
| `⌘/Ctrl` + `Z` | 復原（加 Shift 重做） |

- 改長、改短一個音，小節會自動補休止符或借後面的拍子，拍數永遠正確。
- 符槓依拍子自動分組，休止符照拍子對齊（依《Behind Bars》的記譜規則）。
- 工具列還有力度（pp–ff）、延長記號、斷音、重音。

### 聲部管理

點譜上的聲部名稱，可以改名、換樂器、改樂器調（例如 B♭ 小號、C 調小號）、調整順序、只聽這部、複製一份來改、刪除。工具列的「聲部」選單可以新增聲部：人聲、鍵盤、弦樂、木管、銅管和打擊樂器都有，交響樂也行。

![點聲部名稱跳出的選單](docs/screenshots/voice-menu.png)

- **移調樂器**：B♭ 小號、F 調法國號等，會顯示演奏者實際看的譜，播放時還是實際音高。數字鍵照那個聲部譜上寫的音（固定唱名時 1 是譜上的 C）。
- **爵士鼓**：數字鍵變成選鼓（1 大鼓、2 小鼓、3 腳踏鈸……），Shift + 數字可以把幾個鼓疊在同一拍。

### 匯入

☰ 譜庫 →「⬆ 匯入檔案」：

| 檔案 | 處理方式 |
|---|---|
| Legato 文字檔（.txt） | 直接讀取 |
| ABC 記譜法（.abc） | 自動轉成 Legato |
| MusicXML（.musicxml、.mxl、.xml） | 在瀏覽器裡轉換：多聲部、和弦、延音、三連音、歌詞、力度、反覆、移調樂器 |
| PDF、照片 | 本機開發模式下送到伺服器，用 Claude 辨識（需要 API 金鑰，見下方） |

**用自己的 ChatGPT／Gemini／Claude 轉換照片**：譜庫 →「📷 用 ChatGPT／Gemini 轉換照片」。Legato 會複製轉換用的提示詞並打開你選的 AI，你把照片拖進去，再把 AI 的回覆貼回來就好，不用另外付費。可以選只轉人聲、只轉某幾頁。

> 一般聊天 AI 讀多聲部的五線譜常常出錯（調號、小節數都可能讀錯），結果請一定對照原譜檢查。正式要用的譜，建議用 MuseScore、Audiveris、PlayScore 2 這類樂譜辨識軟體轉成 MusicXML 再匯入。

所有匯入的譜都會自動檢查每小節拍數和各聲部的小節數，有問題的地方會用 `//` 註解列在譜的最上面。

### 其他

- **下載與匯出**：上方的 ⬇ 會開一個匯出視窗，先選格式：MP3 練習音檔（手機點開就能聽，可以傳 LINE）、PDF（A4 分好頁，可以印）、PNG／JPG 圖片、MusicXML（Sibelius、MuseScore、Finale、Dorico 都能開）、MIDI、Legato 檔（備份、轉傳）或 ABC。MusicXML 和 MIDI 可以只選某幾個聲部，MIDI 還能指定第幾到第幾小節（也能直接用譜上選取的範圍）。檔名可以改。匯出都是實際音高，轉調會套用進去。
- **拖曳匯入**：把檔案拖進網頁任何地方放開就會匯入。
- **分享**：上方的分享按鈕 → 選連結有效 1 小時、1 天或 1 週 →「🔗 複製連結」，對方在期限內打開，譜就會加進他的譜庫。也可以按「顯示 QR Code」讓大家用手機相機掃，或下載成圖片放進週報、群組。QR Code 在瀏覽器裡產生，連結不會送到其他網站。
- **下載檔案**：⬇ 下載與匯出 → 選「Legato 檔」，或譜庫裡每份譜旁的 ⬇，存成 `.legato.txt`，可以離線保存、用 LINE 或 Email 轉傳；對方用「⬆ 匯入檔案」就能加進譜庫。
- **譜庫**：專案 → 譜，可以新增、複製、改名、刪除。譜不會上傳到雲端，只存在這個瀏覽器的 localStorage；只有自己按分享或用 AI 轉換照片時，譜才會離開這台裝置。
- **深色模式**、**手機版**、縮放（右下角）、小節數顯示方式。

<p>
  <img src="docs/screenshots/export.png" alt="下載與匯出：MP3、PDF、圖片、MusicXML、MIDI 等格式" width="49%">
  <img src="docs/screenshots/share.png" alt="分享：有期限的連結與 QR Code" width="49%">
</p>

<p>
  <img src="docs/screenshots/library.png" alt="譜庫：專案和譜都存在這個瀏覽器" width="66%">
</p>

<p>
  <img src="docs/screenshots/dark.png" alt="深色模式" width="66%">
  <img src="docs/screenshots/phone.png" alt="手機版" width="24%">
</p>

## 進階：文字譜

一般使用不需要看懂文字譜，在譜上點一點就能編輯。每份譜底下還是一段文字，收在「練習設定」的「原始文字」分頁裡。改那裡和改五線譜是同一份資料。

<details>
<summary>文字譜的寫法</summary>

音符用 [ABC 記譜法](https://abcnotation.com/wiki/abc:standard:v2.1)，外面加一層像 Markdown 的寫法：

```
# 歡樂頌 Ode to Joy
composer: L. v. Beethoven
key: C          // 調號，例如 G、Bb、Am
meter: 4/4      // 拍號
tempo: 96       // 每分鐘幾個四分音符
transpose: 2    // 轉調半音數（可省略，用介面調整）

## Soprano {instrument: choir}
E E F G | G F E D | C C D E | E3/2 D/2 D2 |
> Freu-de, schö-ner Göt-ter-fun-ken, Toch-ter aus E-ly-si-um,

## Bass {clef: bass, instrument: choir}
C, C, F,, G,, | G,, G,, C, G,, | C, C, G,, C, | C,3/2 G,,/2 G,,2 |
```

- `## 名稱 {設定}` 開始一個聲部。設定有 `clef`（treble、bass、alto、tenor、treble-8、perc）、`instrument`、`in`（移調樂器：`Bb`、`Eb`、`F`、`A`、`G`、`Bb-low`、`Eb-low`、`octave`）。
- 一個字母是一拍（四分音符）：`C2` 兩拍、`C/2` 半拍、`C3/2` 附點四分、`z` 休止符、`^` 升、`_` 降、`=` 還原。
- `C` 是中央 Do，小寫 `c` 高八度，`c'` 再高八度，`C,` 低八度。
- `>` 開頭的行是上一行音符的歌詞；`_` 延長前一個字，`*` 跳過一個音。
- `//` 之後是註解。

完整範例：[`samples/歡樂頌.legato.txt`](samples/歡樂頌.legato.txt)（四部合唱加歌詞，也是打開網站時的預設譜）。可以從譜庫的「⬆ 匯入檔案」匯入。

樂器：choir、oohs、piano、organ、violin、viola、cello、contrabass、strings、harp、guitar、bass、flute、oboe、clarinet、bassoon、altosax、tenorsax、trumpet、horn、trombone、tuba、drums、timpani、xylophone、marimba、glockenspiel、vibraphone。

</details>


## 開發

用 React 19、TypeScript、Vite 開發，五線譜用 [abcjs](https://github.com/paulrosen/abcjs) 畫，音色用 [smplr](https://github.com/danigb/smplr)。

```bash
npm install
npm run dev
```

設計重點、程式架構、辨識伺服器和部署方式，請看 [開發說明](docs/development.md)；關於程式碼的常見問題（檔案大小、測試、狀態管理、重構、AI 協作）在[常見問題](docs/development.md#常見問題)。

## 聯絡

由 Taiming 製作。有問題、建議或想合作，歡迎來信：[eefozeo@gmail.com](mailto:eefozeo@gmail.com)
