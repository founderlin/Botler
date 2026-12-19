# Botler 0.1.0

Botler günlük işlerinizi, kararlarınızı ve taslaklarınızı bilgisayarınızda takip eder. İlk açılışta çalışma alanı boştur.

[Botler](README.md) · [中文](docs/guide/zh/01-getting-started.md) · [English](docs/guide/en/01-getting-started.md)

![Botler](docs/guide/images/botler/empty.png)

## Depo yapısı

| Yol | İçerik |
|---|---|
| `apps/desktop` | Electron uygulaması (ana süreç, renderer, paketleme) |
| `apps/mobile` | Android uygulaması (React Native + Expo) |
| `apps/relay` | Telefon ve yürütücü bağlantıları için aktarıcı (Cloudflare Worker) |
| `apps/runner`, `apps/cli` | Başsız (headless) yürütücü ve komut satırı girişi |
| `apps/plugins` | Dahili eklentiler (MCP ve/veya beceriler) |
| `packages/teams/builtin` | Çevrimdışı kullanım için dahil edilen roller ve gruplar; tam rol kütüphanesi [pibot-roles](https://github.com/pibotspace/pibot-roles) deposundadır |
| `packages/*` | Beş katman halinde beyin ve yetenekleri; bkz. [AGENTS.md](AGENTS.md) |
| `docs/guide`, `docs/privacy` | Kullanıcı kılavuzu ve giden bağlantı notları |
| `tests`, `tools` | Uçtan uca test paketleri, sahte model ve geliştirme araçları |

Ajan çekirdeği [pi](https://github.com/earendil-works/pi)'dir, npm bağımlılığı olarak sabitlenmiştir ve yalnızca `packages/agent` içinde kullanılır. Beyin Electron'a bağımlı değildir, bu nedenle aynı kod başsız olarak da çalışır.


## Lisans

[Apache License 2.0](LICENSE). Atıflar için [NOTICE](NOTICE) ve [THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES) dosyalarına bakın.
