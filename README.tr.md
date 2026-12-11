<div align="center">

# ⚡ PushFTP

**PHP, HTML, CSS ve web projelerini tıpkı `git push` gibi FTP / FTPS / SFTP sunucularına gönderin.**

*Yalnızca değişen dosyalar yüklenir. Her gönderime commit mesajı gibi bir not yazabilirsiniz. `Ctrl+S` yaptığınızda canlı siteniz kendiliğinden yenilenir. Yapay zekâ asistanları CLI veya yerleşik MCP sunucusu üzerinden yayın yapabilir.*

<p>
  <img src="https://img.shields.io/badge/TypeScript-5.7-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Electron-35-47848F?style=flat-square&logo=electron&logoColor=white" alt="Electron" />
  <img src="https://img.shields.io/badge/Protokoller-FTP%20%7C%20FTPS%20%7C%20SFTP-22C55E?style=flat-square" alt="Protokoller" />
  <img src="https://img.shields.io/badge/AI-CLI%20%2B%20MCP-8B5CF6?style=flat-square" alt="AI Uyumlu: CLI ve MCP" />
  <img src="https://img.shields.io/badge/Dil-TR%20%7C%20EN-F59E0B?style=flat-square" alt="Diller" />
  <img src="https://img.shields.io/badge/Veri%20Toplama-Sıfır-10B981?style=flat-square" alt="Sıfır Veri Toplama" />
  <img src="https://img.shields.io/badge/Lisans-Ticari%20Olmayan-EF4444?style=flat-square" alt="Ticari Olmayan Lisans" />
</p>

**[English](README.md)** · **[Türkçe](README.tr.md)** · **[Lisans](LICENSE)** · **[Ticari Lisans İletişim](mailto:support@yusahancig.com.tr)**

</div>

---

## Tek Cümlede

PushFTP proje klasörünüze bakar, son yayından beri eklediğiniz, değiştirdiğiniz veya sildiğiniz dosyaları bulur ve **sadece onları** FTP, FTPS veya SFTP üzerinden hostinginize gönderir. Terminalden, küçük bir masaüstü uygulamasından ya da bir yapay zekâ asistanı aracılığıyla kullanabilirsiniz.

---

## 🎯 Hangi Soruna Çözüm Üretir?

Vercel veya Netlify gibi platformlarda Next.js/React projelerini `git push` ile saniyeler içinde yayınlamak çok kolaydır.
**Ancak hâlâ çok sayıda site cPanel, Plesk, DirectAdmin, InfinityFree gibi klasik hostinglerde PHP, HTML, CSS, JS, WordPress veya statik dosyalarla çalışır.** Orada her küçük düzenleme yorucu ve hataya açık bir sürece dönüşür:

| Klasik FTP Sorunu | PushFTP Çözümü |
| :--- | :--- |
| FileZilla'yı açıp hangi 2–3 dosyayı değiştirdiğini hatırlamaya çalışmak | **SHA-256 + Git Diff Takibi:** **eklenen (`+`), değişen (`~`) ve silinen (`-`)** dosyaları kendisi bulur. |
| Değişmemiş binlerce görseli ve `vendor/` klasörünü baştan yüklemek | **Artımlı Yükleme:** değişmeyen dosyalar atlanır. |
| Yanlışlıkla `.env`, `.git/` veya şifre dosyalarını sunucuya atmak | **Dahili Güvenlik Kuralları:** `.git/`, `.env`, `.pushftp.credentials.json`, `.gitignore` ve `.ftpignore` kurallarına uyulur. |
| Yanlış klasör yüzünden (`/htdocs` yerine `/public_html` açılması gibi) sitenin güncellenmemesi | **Salt-Okunur Klasör Algılama:** sunucuda klasör açmadan gerçek dizini (`/htdocs`, `/public_html`, `/httpdocs`, `/www`, `/`) bulur. |
| "Geçen salı ne yayınlamıştım, neden?" | **Gönderim Notları:** her push'a commit mesajı gibi kısa bir not yazılır. Geçmişte not ve giden dosyalar birlikte görünür. |
| Her yüklemeden sonra tarayıcıda yenile tuşuna basmak | **Canlı Önizleme:** önizleme penceresi gerçek sitenizi gösterir ve her otomatik gönderimden sonra kendiliğinden yenilenir. |
| Her projenin ayrı kurulum istemesi (WordPress, Laravel, Vite, Next…) | **Projeye Göre Otomatik Ayar:** yeni bir proje, türüne uygun yükleme klasörü, build komutu ve hariç tutma kurallarıyla gelir. |
| Canlı site bozulduğunda eski sürüme dönememek | **Git Commit Rollback:** sunucuyu istediğiniz eski commit'e geri eşitler. |
| Yapay zekâ asistanlarının klasik FTP hostinglere yayın yapamaması | **AI uyumlu CLI (`--yes`, `--json`) ve MCP sunucusu (`pushftp mcp`):** Claude Code, Cursor, Antigravity, Codex, Windsurf ve benzerleri güvenle kontrol eder, önizler ve yayınlar. |

---

## 🛠️ Ne İşe Yarar?

- **PHP, HTML, CSS, JS, WordPress ve Laravel sitelerini** FTP, FTPS (TLS) veya SFTP (SSH) hostinglere yayınlar.
- **Build gerektiren projelerde** (Vite, Next.js static export, Nuxt generate, Astro, Angular, SvelteKit static, Gatsby, Eleventy, CRA, Vue CLI) build'i çalıştırır ve çıktı klasörünü yükler.
- **Tek başına çalışan geliştiriciler ve öğrenciler** için bulut hosting veya CI ücreti ödemeden Git hızında yayın sağlar.
- **Yapay zekâ ile kodlamada** asistan dosyaları düzenler, PushFTP yalnızca değişenleri "ne değişti" notuyla birlikte gönderir.

---

## 🧭 Mimari

```mermaid
flowchart LR
  A["Yerel Proje<br/>(PHP / HTML / CSS / Git)"] -->|SHA-256 & Git Diff| B["PushFTP Çekirdeği"]
  B -->|CWD + STOR / DELE| D["FTP · FTPS · SFTP Sunucusu<br/>(/htdocs, /public_html, /)"]
  B -->|Dry Run / JSON| C["Terminal CLI"]
  B -->|stdio JSON-RPC| M["MCP Sunucusu<br/>(Claude Code, Cursor, …)"]
  B -->|AES-256-GCM Yerel Anahtar| E["~/.pushftp/local.key"]
  A -.->|Ctrl+S Canlı İzleme| B
  D -.->|gönderimden sonra yenile| P["Canlı Önizleme penceresi"]
```

---

## 📦 Kurulum

### Windows: tek tık

1. [nodejs.org](https://nodejs.org) adresinden **Node.js 20 veya üstünü** kurun.
2. Bu depoyu indirin veya klonlayın.
3. **`PushFTP.bat`** dosyasına çift tıklayın.

İlk açılışta bağımlılıklar kurulur ve uygulama derlenir (bir kez, birkaç dakika). Sonraki açılışlar bir saniye sürer; kaynak kod değişirse kendini yeniden derler. Belirli bir siteyi açmak için **site klasörünü `PushFTP.bat` dosyasının üstüne sürükleyip bırakın**. Klasör vermezseniz en son kullandığınız proje açılır.

Terminal CLI ve MCP sunucusu için aşağıdaki elle kurulum adımlarını izleyin.

### 1. Gereksinimler
- **Node.js `>= 20`** ([nodejs.org](https://nodejs.org))
- **Git** (opsiyonel: Git olmayan düz klasörlerde de Klasör Modu ile çalışır)

### 2. İndirme ve Derleme

```bash
git clone https://github.com/<kullanici-adin>/pushftp.git
cd pushftp
npm install
npm run build
```

> **Windows / npm 11+ notu:** `npm` Electron'un kurulum scriptini atladıysa (`electron.exe` inmediyse) şunu çalıştırın:
> ```bash
> node node_modules/electron/install.js
> ```
> *(Sadece terminal CLI ve MCP sunucusunu kullanacaksanız `ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm install` yeterlidir.)*

### 3. `pushftp` Komutunu Her Yerden Kullanma (Opsiyonel)

```bash
npm link
pushftp --help
```

*(`npm link` yapmadan da `node <proje-yolu>/bin/pushftp.js …` şeklinde çalıştırabilirsiniz.)*

---

## 🚀 Hızlı Başlangıç (2 dakika)

```bash
cd sitem
pushftp init                              # host, kullanıcı, şifre sorar; sunucu klasörünü ve proje türünü algılar
pushftp status                            # son yayından beri ne değişti?
pushftp push --dry-run                    # önizleme, sunucuya dokunmaz
pushftp push -m "Menü fiyatları güncellendi"  # sadece değişenleri notuyla gönderir
pushftp history                           # notlar, dosyalar, commit'ler, süreler
```

Tıklamayı mı seviyorsunuz? Proje klasöründe `pushftp ui` çalıştırın veya `PushFTP.bat` kullanın.

---

## 💻 Terminal (CLI) Komutları

| Komut | Seçenekler | Açıklama |
| :--- | :--- | :--- |
| `pushftp init` | `-d <klasör>`, `-y`, `--json`, `--protocol`, `--host`, `--port`, `--user`, `--password`, `--key`, `--remote`, `--local`, `--site <url>`, `--delete-removed`, `--no-gitignore`, `--insecure-tls`, `--test` | Bu proje için FTP/FTPS/SFTP ayarı (etkileşimli veya etkileşimsiz). |
| `pushftp test` | `-d <klasör>`, `--json` | Bağlantıyı test eder, klasör açmadan web kökünü (`/htdocs`, `/public_html`, …) bulur. |
| `pushftp status` | `-d <klasör>`, `--json` | Dal/commit bilgisi, son yayın zamanı, bekleyen değişiklikler. |
| `pushftp diff` | `-d <klasör>`, `--json` | Yüklenecek veya silinecek dosyaların tam listesi. |
| `pushftp push` *(diğer adı `deploy`)* | `-d <klasör>`, `-m <not>`, `-y`, `--dry-run`, `--force`, `--commit <ref>`, `--json` | Değişen dosyaları gönderir. `-m` geçmişe not yazar; `--force` takip edilen her dosyayı yeniden yükler. |
| `pushftp watch` | `-d <klasör>`, `-m <not>` | Her kayıtta (`Ctrl+S`) otomatik gönderir. `-m` her otomatik gönderime eklenir. |
| `pushftp history` | `-d <klasör>`, `--json` | Notlar, dosyalar, commit SHA'ları, sayılar ve sürelerle yayın geçmişi. |
| `pushftp rollback <commit>` | `-d <klasör>`, `-m <not>`, `-y`, `--json` | Sunucuyu önceki bir Git commit'ine geri eşitler. |
| `pushftp hook <install\|remove\|status> [tür]` | `-d <klasör>` | Otomatik `post-commit` veya `pre-push` Git hook'larını yönetir. |
| `pushftp mcp` | `-d <klasör>` | Yapay zekâ asistanları için MCP sunucusunu (stdio) başlatır. |
| `pushftp lang [tr\|en]` | — | CLI ve masaüstü dilini değiştirir. |
| `pushftp ui [klasör]` | — | `[klasör]` için masaüstü arayüzünü açar. |

> **Windows'ta Git Bash:** Git Bash `/htdocs` gibi argümanları `C:/Program Files/Git/htdocs` yapar. PushFTP bunu `--remote` için kendisi düzeltir. Başka araçlarda komutun başına `MSYS_NO_PATHCONV=1` ekleyin.

---

## 📝 Gönderim Notları (commit mesajı gibi)

Her push'a "ne değişti?" sorusunu cevaplayan kısa bir not (en fazla 500 karakter) yazabilirsiniz. Not, sunucuya giden dosyaların listesiyle (push başına en fazla 200) birlikte `.pushftp.state.json` içinde saklanır.

- **Masaüstü arayüzü:** notu gönder butonunun üstündeki kutuya yazın. `Ctrl+Enter` gönderir.
- **CLI:** `pushftp push -m "İletişim formu doğrulaması düzeltildi"`. `-m` vermezseniz etkileşimli terminalde PushFTP not ister (Enter ile geçebilirsiniz).
- **Watch modu:** `pushftp watch -m "Ana sayfa yenileniyor"` o oturumdaki her otomatik gönderime bu notu ekler.
- **Geçmiş:** `pushftp history` ve **Geçmiş** sekmesi notu (not yoksa Git commit mesajını), kayıtla başlayan gönderimler için `otomatik` etiketini ve yüklenen/silinen dosyaları gösterir.

---

## 🔄 Canlı Önizleme: siteniz kendiliğinden yenilenir

Dosyayı kaydedersiniz, değişiklik sunucuya gider, sayfa yenilenir. FTP programı yok, yenile tuşu yok.

1. Sitenizin genel adresini girin: masaüstü arayüzünde **Ayarlar → Site Adresi**, ya da `pushftp init --site https://ornek.com`.
2. **Yayınla** sekmesinde **Canlı Önizleme**'ye tıklayın. Gerçek sitenizi gösteren bir pencere açılır ve **Kaydedince Gönder** açılır.
3. Düzenleyip `Ctrl+S` yapın. PushFTP değişen dosyaları yükler, ardından önizleme penceresini önbelleği atlayarak yeniler. Pencere başlığında son yenileme saati görünür.

Canlı Önizleme masaüstü arayüzünün bir parçasıdır. Terminalde `pushftp watch` her kayıtta gönderir ama tarayıcıyı siz yenilersiniz. Sitenizin dışına çıkan bağlantılar normal tarayıcınızda açılır. Başka bir projeye geçince Kaydedince Gönder kapanır.

---

## 🧩 Her Projeye Uygun Ayarlar

Bir klasörde henüz `pushftp.json` yoksa PushFTP dosyalara bakar ve yükleme klasörünü, build komutunu ve hariç tutma kurallarını o proje türüne göre doldurur. Kaydetmeden önce Ayarlar sekmesinde ne bulduğunu gösterir. Var olan bir `pushftp.json` asla ezilmez; FTP ayarları ve şifreler her proje için ayrı saklanır.

| Algılanan proje | Yükleme klasörü | Build | Ayrıca hariç tutulanlar |
| :--- | :--- | :--- | :--- |
| WordPress | `.` | — | `wp-config.php`, `wp-content/uploads/`, `wp-content/cache/`, `wp-content/upgrade/`, `wp-content/debug.log` |
| Laravel | `.` | — | `storage/logs/`, `storage/framework/{cache,sessions,views}/`, `tests/` |
| Next.js (static export) | `out` | `build` scripti | — |
| Nuxt | `.output/public` | `generate` (yoksa `build`) | — |
| Vite / Vue CLI / Astro | `dist` | `build` scripti | — |
| Angular | `dist/<proje>/browser` (`angular.json`'dan) | `build` scripti | — |
| SvelteKit (static) / CRA | `build` | `build` scripti | — |
| Gatsby | `public` | `build` scripti | — |
| Eleventy | `_site` | `build` scripti | — |
| Düz PHP veya statik HTML | `.` | — | `package.json`, `package-lock.json` (varsa) |

Her projede `node_modules/`, `.env` ve `.env.*` de hariç tutulur. Build komutları lock dosyasına bakılarak sizin paket yöneticinizle (`npm`, `pnpm`, `yarn` veya `bun`) çalışır.

Projeler arası geçiş hızlıdır: PushFTP bir dosyanın boyutu ve değişiklik zamanı aynı kaldıkça onu tekrar okumaz, son yayında hesaplanan özetini kullanır. Az önce kaydedilmiş dosyalar ise her zaman yeniden okunur.

---

## 🤖 Yapay Zekâ Asistanlarıyla Kullanım

Bir yapay zekâ asistanı (Claude Code, Cursor, Antigravity, Codex, Copilot, Windsurf veya bir CI scripti) sitenizi iki yoldan yayınlayabilir. İkisi de aynı motoru ve aynı güvenlik kurallarını kullanır.

| | **MCP sunucusu** (önerilen) | **`--json` / `--yes` ile CLI** |
| :--- | :--- | :--- |
| AI nasıl çağırır | Araç olarak: `pushftp_status`, `pushftp_push`, … | Terminal komutu olarak: `pushftp push --yes --json` |
| Kurulum | Asistana bir kez `pushftp mcp` eklenir | Asistan terminal kullanabiliyorsa gerek yok |
| Gönderim notu | Gerçek push'ta `message` zorunlu | `-m "…"` verilir |
| En uygun | Sohbet tabanlı asistanlar ve editörler | Terminali olan ajanlar, CI, scriptler |

**Şifreler yapay zekâdan geçmez.** FTP şifresini bir kez `pushftp init` ile ya da masaüstü arayüzünden girersiniz (bilgisayarınızda şifreli saklanır) veya `PUSHFTP_PASSWORD` ortam değişkenine yazarsınız. Asistanın şifreyi görmesine gerek yoktur.

### Yol A: MCP sunucusu (`pushftp mcp`)

`pushftp mcp`, stdio üzerinden bir [Model Context Protocol](https://modelcontextprotocol.io) sunucusu başlatır. Asistan şu araçları görür:

| Araç | Ne yapar | Sunucuyu değiştirir mi? |
| :--- | :--- | :--- |
| `pushftp_status` | Ayar özeti ve bekleyen `+ / ~ / -` dosyalar | Hayır |
| `pushftp_push` | Değişen dosyaları yükler. `dryRun: true` değilse `message` zorunludur. `force: true` her şeyi yeniden yükler. | Evet |
| `pushftp_history` | Notları ve dosyalarıyla son yayınlar (`limit`, varsayılan 10) | Hayır |
| `pushftp_test_connection` | Giriş yapar ve olası web kökü klasörlerini listeler | Hayır |
| `pushftp_rollback` | Sunucuyu bir Git commit'ine geri eşitler (`commit`, isteğe bağlı `message`) | Evet |

Her araç isteğe bağlı bir `dir` alır. Göreli yollar sunucunun başlatıldığı klasöre (veya `--dir`'e) göre çözülür.

**Claude Code** (site klasörünüzün içinde çalıştırın):

```bash
claude mcp add --transport stdio pushftp -- pushftp mcp
# Ekiple .mcp.json üzerinden paylaşmak için:
claude mcp add --scope project --transport stdio pushftp -- pushftp mcp
```

**Cursor** (`.cursor/mcp.json`), **Claude Desktop** (`claude_desktop_config.json`), **Antigravity**, **Windsurf** ve diğer MCP istemcileri aynı JSON'u kullanır:

```json
{
  "mcpServers": {
    "pushftp": {
      "command": "pushftp",
      "args": ["mcp", "--dir", "/yol/sitem"]
    }
  }
}
```

> **Windows:** bazı istemciler `pushftp.cmd`'yi (`npm link` kısayolu) doğrudan başlatamaz. O durumda Node'u çağırın:
> `"command": "node", "args": ["C:/yol/pushftp/bin/pushftp.js", "mcp", "--dir", "C:/yol/sitem"]`

Sonra sadece şunu söyleyin: *"Değişikliklerimi hostinge gönder."* Asistan durumu kontrol eder, isterse önce önizler ve değişikliği anlatan bir notla gönderir.

### Yol B: `--json` ve `--yes` ile CLI

- Etkileşimli sorular otomatik terminalleri kilitler: `--yes` (`-y`) onları atlar.
- Renkli çıktıyı ayrıştırmak zordur: `--json`; `init`, `test`, `status`, `diff`, `push`, `history` ve `rollback` için temiz JSON basar.
- Etkileşimsiz bir terminalden gerçek push için `--yes` gerekir; yanlışlıkla yayın olmaz.

```bash
# 1. Son yayından beri ne değişti?
pushftp status --json

# 2. Sunucuya dokunmadan önizle
pushftp push --dry-run --json

# 3. Ne değiştiğini söyleyen bir notla yayınla
pushftp push --yes --json -m "Ana sayfaya fiyat bölümü eklendi"

# 4. Bir şey bozulursa sağlam bir commit'e dön
pushftp rollback <commit-sha> --yes --json -m "Fiyat bölümü geri alındı"
```

**AI tarafından ilk kurulum** (şifre ortam değişkeninden, terminal geçmişinde kalmaz):

```bash
# PowerShell
$env:PUSHFTP_PASSWORD="ftp-sifreniz"
pushftp init --yes --protocol ftp --host ftp.ornek.com --user kullanici --test --json

# Bash / Zsh
PUSHFTP_PASSWORD="ftp-sifreniz" pushftp init --yes --protocol ftp --host ftp.ornek.com --user kullanici --remote /htdocs --site https://ornek.com --test --json
```

> `--remote` verilmezse `--test` sayesinde sunucudaki `/htdocs`, `/public_html`, `/httpdocs` veya `/` otomatik bulunur.

<details>
<summary><b><code>pushftp push --yes --json -m "…"</code> çıktısı (kısaltılmış)</b></summary>

```json
{
  "success": true,
  "dryRun": false,
  "uploaded": ["assets/app.css", "index.php"],
  "deleted": [],
  "skipped": 14,
  "bytesTransferred": 3072,
  "durationMs": 842,
  "historyEntry": {
    "message": "Ana sayfaya fiyat bölümü eklendi",
    "uploadedCount": 2,
    "deletedCount": 0,
    "files": [
      { "path": "assets/app.css", "kind": "added" },
      { "path": "index.php", "kind": "modified" }
    ]
  }
}
```

</details>

### Hazır AI Kuralı (`AGENTS.md`, `CLAUDE.md`, `.cursorrules`)

```markdown
## FTP Yayınlama (PushFTP)
- PushFTP MCP araçları varsa onları kullan: önce pushftp_status, sonra kısa bir `message` ile pushftp_push.
- Yoksa CLI kullan: `pushftp status --json`, ardından `pushftp push --dry-run --json`.
- Ne değiştiğini söyleyen bir notla yayınla: `pushftp push --yes --json -m "<ne değişti>"`.
- Proje ayarlı değilse benden `pushftp init` çalıştırmamı iste. FTP şifresini sohbette asla isteme.
- `.pushftp.credentials.json` ve `.pushftp.state.json` dosyalarını asla okuma, yazdırma veya commit etme.
```

---

## 🖥️ Masaüstü Uygulaması

`PushFTP.bat` ile, proje klasöründe `pushftp ui` ile ya da bu depoda `npm start` ile açılır.

- **Yayınla:** kaydettikçe güncellenen değişiklik listesi (`+` / `~` / `-`), not kutusu, **Gönder**, **Önizle (Dry Run)**, **Tümünü Gönder**, **Kaydedince Gönder** ve **Canlı Önizleme**.
- **Geçmiş:** her yayın notuyla birlikte, kayıtla başlayanlar için `otomatik` etiketi, gönderilen dosyalar ve tek tıkla **Geri Dön (Rollback)**.
- **Ayarlar:** FTP / FTPS / SFTP kurulumu, algılanan proje türü, sunucu klasörlerini klasör açmadan okuyan **Sunucudan Algıla** butonu, Canlı Önizleme için **Site Adresi**, `.gitignore` / `.ftpignore` desteği ve Git hook anahtarı.

---

## 🔒 Güvenlik ve Gizlilik

PushFTP **hiç veri toplamaz** ve **dışarıya kendi başına istek atmaz**. Yalnızca sizin tanımladığınız FTP/FTPS/SFTP sunucusuna bağlanır (Canlı Önizleme'de de girdiğiniz site adresini açar).

- **Yerel şifreleme:** şifreler bilgisayarınızda üretilen bir anahtarla (`~/.pushftp/local.key`, `0600`) `AES-256-GCM` ile şifrelenip `.pushftp.credentials.json` içinde tutulur.
- **Otomatik `.gitignore` koruması:** `.pushftp.credentials.json` ve `.pushftp.state.json` `.gitignore`'a eklenir ve asla yüklenmez.
- **Ortam değişkenleri:** `PUSHFTP_USERNAME`, `PUSHFTP_PASSWORD`, `PUSHFTP_PRIVATE_KEY`, `PUSHFTP_PASSPHRASE`.
- **MCP sunucusu:** asistanlara sohbette şifre istememelerini ve şifre dosyasını okumamalarını söyler. Araç sonuçlarında şifre asla dönmez.

---

## 🛠️ Geliştirme

```bash
npm run typecheck   # Sıkı TypeScript kontrolleri (Node + React arayüzü)
npm run build       # Çekirdek/CLI/Electron/MCP derlemesi + React paketleme
npm test            # Birim, CLI, izleyici, MCP ve yerel FTP sunucusu testleri
```

Pull request açmadan önce [CONTRIBUTING.md](CONTRIBUTING.md) dosyasına bakın.

---

## 📜 Lisans ve Ticari Kullanım

Telif Hakkı © 2026 **Yuşa Han Çığ**. Tüm hakları saklıdır.

- Bu proje **Ticari Olmayan Kaynak Açık Lisans** ([`LICENSE`](LICENSE)) ile paylaşılmıştır.
- Kişisel, eğitim ve ticari olmayan amaçlarla, telif bildirimini koruyarak kullanabilir, inceleyebilir, değiştirebilir ve paylaşabilirsiniz.
- Ayrı ve yazılı bir ticari lisans olmadan **ticari kullanım yasaktır**.

📩 **Ticari lisans ve iş birliği talepleri için:** [support@yusahancig.com.tr](mailto:support@yusahancig.com.tr)

---

<div align="center">

<sub>Powered by <b>YusaHanC</b></sub>

</div>
