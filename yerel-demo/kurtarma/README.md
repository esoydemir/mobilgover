# Makine kaybından dönüş

Pilot bilgisayarı kaybolursa geri dönebilmek için iki şeyin **o bilgisayarın dışında** bulunması gerekir:

1. şifreli yedek klasörü,
2. anahtar klasörü (`yedek.key`, `mfa.key`) — yedeklerden **ayrı** bir yerde.

Aynı bilgisayardaki başka bir sürücü ya da kapsayıcı sayılmaz. Anahtar olmadan yedek açılamaz.

## Kaynak bilgisayarda (her aktarımda)

```powershell
node yerel-demo/kurtarma/disa-aktar.mjs --proje goverhub-pilotfix --yedek-hedef <bilgisayar dışı yedek klasörü> --anahtar-hedef <ayrı anahtar klasörü>
```

Yeni yedek alır, doğrular ve kopyalar. Hiçbir şey silmez, farklı bir anahtarın üstüne yazmaz. Kendiliğinden çalışmaz:
son aktarımdan sonraki kayıtlar kaybolur.

## Yeni bilgisayarda

Gerekenler: Docker (compose v2), Node 18+, Git ve internet (kod GitHub'dan, imajlar ve paketler ilk derlemede indirilir).

```powershell
git clone --branch goverhub-mobile https://github.com/esoydemir/mobilgover.git
```

```powershell
node mobilgover/yerel-demo/kurtarma/kurtar.mjs --yedek <yedek klasörü> --anahtar <anahtar klasörü>
```

- Boş bir kurulum açar (`goverhub-kurtarma`, http://127.0.0.1:8120). Aynı adda veri varsa durur; üzerine yazmaz.
- Port ya da ağ doluysa `--port`, `--altag` verin.
- Giriş, son vaka, kanıt dosyası, uzman belgesinin güncel sürümü, özet karşılaştırması ve denetim PDF'ini kendisi dener;
  geri gelen son işlem zamanını ve süreyi `sonuc.json` ile yazar.
- Tarama motoru imzasını indirene kadar yeni yüklenen dosyalar bekler; daha önce taranmış dosyalar açılır.

## Sınırlar

- Doğrulama adımı yalnız demo kipinde çalışır (giriş kodu demo posta kutusundan okunur). `deploy/` ile kurulan pilot
  ortamı için bu paket denenmemiştir.
- Ağ profil fotoğrafı dosyaları yedekte yoktur.
- `.github/workflows/kurtarma-tatbikati.yml` aynı adımları iki ayrı GitHub makinesinde, o koşuda üretilen sentetik veriyle
  çalıştırır. Bu, paketin kaynak makine olmadan işlediğini gösterir; pilot bilgisayarının yedeğinin dışarıda olduğunu göstermez.
