# data／街景（js/street.js）執行時要讀的原始資料

全部是從 Unity 專案 `C:\Android\DIY_MT_Unity_b\Assets\` **複製**過來的（原檔沒動、內容沒改）。
`Pmx/` 裡的照片和遮罩在 Unity 那邊副檔名是 `.bytes`，其實是 JPG／PNG，複製時只改了副檔名。

| 這裡的檔案 | Unity 專案裡的原檔 | 內容 | 給哪個函式 |
|---|---|---|---|
| `T21_bld.bytes` | `Glow/Data/T21_bld.bytes` | 房子的網格：int 頂點數、int 三角形數、float×3 頂點（模型 mm：x 東、y 北、z 上）、int×3 索引 | `Load` 第 1 個參數 |
| `T21_gnd.bytes` | `Glow/Data/T21_gnd.bytes` | 地形＋地面板的網格（同上格式） | `Load` 第 2 個參數 |
| `T21_street_pts.bytes` | `Glow/Data/T21_street_pts.bytes` | 舊的光點資料；`Load` 只檢查有沒有給，內容不用 | `Load` 第 3 個參數 |
| `T21_mesh.bytes` | `Resources/T21_mesh.bytes` | 實體板子（追蹤用）的網格，開頭 `DZMS`；只用來判斷點兩下點到哪裡 | `Load` 第 4 個參數 |
| `T21_ortho.bytes` | `Resources/T21_ortho.bytes` | 空拍影像：int 寬、int 高，後面是 RGB（第 0 列＝z=0） | `LoadOrtho` |
| `T21_trees.bytes` | `Resources/T21_trees.bytes` | 樹冠高度：int 600、int 500，後面每格 1 byte（×0.1 m） | `LoadTrees` |
| `T21_lmavg.bytes` | `Resources/T21_lmavg.bytes` | 每 6 m 一格的地面平均受光（烘焙時算的）：int 寬、int 高，後面每格 5 個 float | `SetLmAvg` |
| `Pmx/pmx_list.txt` | `Resources/Pmx/pmx_list.txt` | 實景照片清單，每列（tab 分隔）：編號 k、x、z、朝向 yaw、亮度校正 gain、路面顏色 r g b、拍攝者 | `LoadPanos`（傳文字） |
| `Pmx/p_NN.jpg` | `Resources/Pmx/p_NN.bytes` | 第 NN 張 360 環景照片（JPEG，2048×1024） | 解碼後放進 `BuildData` 的 `panoPix.px` |
| `Pmx/p_NN_m.png` | `Resources/Pmx/p_NN_m.bytes` | 那張照片的遮罩（PNG，512×256 灰階：0 可用、128 拍照的車頂、255 天空） | 解碼後放進 `panoPix.mask` |

NN＝00–11、13–58（共 58 張，沒有 12）；檔名的 NN 就是 `pmx_list.txt` 第一欄的 k（兩位數）。

右上角那張 3D 位置圖（`js/map3d.js`）和教學的字：

| 這裡的檔案 | 內容 | 怎麼來的 |
|---|---|---|
| `T21_map3d.bytes`、`M50_map3d.bytes` | 每棟房子的外框線（簡化過的輪廓＋高度），一塊板子／新四塊各一份 | 從房子網格算出來的；App 的 `Resources/` 用同一份 |
| `DzHand2.woff` | 教學的手寫字，只有教學用到的 331 個字（換過內容就換檔名，離線存檔才會更新）| 從「清松手寫體1」裁出來；教學文字有新的字要重裁：`C:\Android\DIY_MT\data\fonts\JasonHandwriting1\subset.py` |
| `DzHand-OFL.txt` | 這個字體的授權全文 | 要跟字體放在一起 |

這個資料夾裡其他的檔（`DzStars.bytes`、`T21_pts.bytes`…）不是街景這部分複製的。

沒有複製的：真實照片 3DGS（`LoadGS` 吃的 `T21_gs.bytes`）——Unity 場景裡沒有接這個檔，所以沒有。

## 出處

- **空拍影像**（`T21_ortho.bytes`，以及由它判讀出來的 `T21_trees.bytes`）：內政部國土測繪中心（NLSC）正射影像。
- **教學的手寫字**（`DzHand2.woff`）：清松手寫體1（JasonHandwriting1），作者 **游清松 Jason (Yu Ching Sung)**，授權 **SIL Open Font License 1.1**，
  https://github.com/jasonhandwriting/JasonHandwriting 。
- **實景照片**（`Pmx/p_NN.jpg`、`Pmx/p_NN_m.png`、`Pmx/pmx_list.txt`）：Panoramax 貢獻者 **Irvin Chen**、**LisbethW1130**，授權 **CC BY-SA 4.0**。
  每一張是誰拍的寫在 `pmx_list.txt` 每列最後一欄；畫面上用到照片時要標示拍攝者和授權。
