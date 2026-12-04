# Atölye FairyGUI

Node.js 24 veya daha yeni bir Node.js sürümüyle proje klasöründe çalıştır.

    node server.mjs

[FairyGUI çalışma alanını](http://127.0.0.1:4173/fairy.html) aç. Kökünde **.fairy** bulunan klasörü seç. **--source** ile önceden tanımlı bir proje kartı ekleyebilirsin.

    node server.mjs --source "C:\Projects\MyFairyGUIProject"

## Düzenleme ve revizyon

Paketler panelinden bileşeni aç. Hiyerarşi araması örneğin **buttonCannonSwitch** öğesini bulur. **Normal ikon** ve **Seçili ikon** paket kaynaklarından seçilebilir. **Durumlar** önizlemeyi, **Kaydet** kaynak XML revizyonunu değiştirir. **Tuvalde taşı** aracı bağımsız öğelerin konumuna yeni bir taslak değer verir.

Servis ortak revizyonları **.fairyboard** dizininde tutar. Aynı dosya iki oturumda değiştirilirse çakışmayı gösterir. Yerel imleçleri denemek için aynı proje adresini aynı portta iki ayrı tarayıcı penceresinde aç. **?user=Ayse** ve **?user=Deniz** ile yerel imleçlere isim verebilirsin. **?role=viewer** salt okunur oturumu açar. Yerel servis bu makinenin loopback adresinden çalışır.

Aynı projedeki kullanıcıların renkli imleçleri editör panellerinde görünür. Tuvalde imleçler aynı bileşen ve revizyon eşleştiğinde görünür. Ekipte biri kaydettiğinde taslaksız oturum yeni revizyonu alır, açık taslağı olan oturumda revizyon bildirimi görünür. YouTrack bağlantısı için `createServer` içindeki `authorize` sağlayıcısı, doğrulanmış kullanıcı kimliğini `id`, görünen ismini `name` ve çalışma alanı rolünü `role` olarak döndürebilir.

**Ekip görünümü** menüsünden bir ekip üyesi seçerek tuvalini, bileşen sekmelerini, panel ölçülerini ve açtığı seçenek listelerini canlı izle. Sağ üstte açık bileşen ve revizyondaki etkin kişiler görünür. Katılımcılar paylaşılan görünümde klasörleri, sekmeleri ve hiyerarşiyi gezebilir, görünürlük denemeleri yapabilir ve **Play** kontrollerine tıklayabilir. Özellik değeri seçmek düzenleyici yetkisi gerektirir. Paylaşılan tıklamalar gösterimi ve gösterenin taslağını etkiler. Ortak revizyonu gösterenin **Kaydet** işlemi oluşturur. **Kendi tuvaline dön** düğmesi yerel sekmeleri ve panel düzenini geri getirir.

## YouTrack dağıtımı

Manifestteki proje sekmesi `studio/index.html` girişini açar. FairyGUI çalışma alanı `studio/fairy.html` üzerinden çalışır ve kaynak dosyaları, revizyonlar ile canlı oturumlar için Atölye servisine bağlanır. YouTrack’in gömülü widget’ını, kimlik bilgisini sunucu tarafında doğrulayan bir bağlantı ile bu servise bağlamak ve hedef projede iki kullanıcıyla sınamak dağıtımın parçasıdır. [JetBrains YouTrack uygulama mimarisi](https://www.jetbrains.com/help/youtrack/devportal/app-architecture.html)

## FairyGUI Editor’a aktarım

**FairyGUI projesi → Proje ZIP’ini indir** seçili revizyonun düzenlenebilir proje ağacını indirir. ZIP’i yeni bir klasöre çıkar ve içindeki **.fairy** dosyasını FairyGUI Editor’da aç. **Bileşen paketini indir**, aynı pakette çözülebilen kaynakları **.fairypackage** olarak hazırlar. **Kaynak paketi aç** bu tek paket biçimini bağımsız bir Atölye projesi olarak içe alır.

İsteğe bağlı Unity çıktısı için **--editor**, projenin yerel ve güvenilen Lua üreticisini de çalıştırmak için **--lua-plugin** ile başlat.

    node server.mjs --source "C:\Projects\MyFairyGUIProject" --editor "C:\Tools\FairyGUI-Editor\FairyGUI-Editor.exe" --lua-plugin "C:\Projects\MyFairyGUIProject\plugins\gencode-lua"

Unity yayın işleri **.fairyboard/native** içindeki ayrı revizyon kopyasında çalışır. Komut satırı yayını FairyGUI Editor Professional gerektirir. Lua çıktısı yapılandırılan eklenti ağacının kaynak revizyonuyla eşleştiği işlerde üretilir.

Tarayıcı önizlemesi tasarıma ve kaynak düzenlemelerine yönelik. Nihai görünüm ve oyun içi davranış için FairyGUI Editor ve hedef Unity SDK’sında doğrulama yapılır.
