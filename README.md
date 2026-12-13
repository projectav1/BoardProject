# Atölye FairyGUI

Node.js 24 veya daha yeni bir Node.js sürümüyle proje klasöründe çalıştır.

    node server.mjs

[FairyGUI çalışma alanını](http://127.0.0.1:4173/fairy.html) aç. Kökünde **.fairy** bulunan klasörü seç. **--source** ile önceden tanımlı bir proje kartı ekleyebilirsin.

    node server.mjs --source "C:\Projects\MyFairyGUIProject"

## Düzenleme ve revizyon

Atölye, paketleri proje altındaki `assets/<paket>/package.xml` kayıtlarından okur. Paket ve bileşen adlarını değiştirmene gerek yoktur. Doğrudan bir bileşen bağlantısı açarsan o bileşen seçilir. Diğer açılışlarda Atölye ana ekranı bileşenler arasındaki bağlantılardan belirler. Birden fazla aday varsa dışa aktarılan ve daha çok bileşen içeren ekranlara öncelik verir.

Paketler panelinden bileşeni aç. Hiyerarşide öğe adına göre arama yapabilirsin. **Normal ikon** ve **Seçili ikon** paket kaynaklarından seçilebilir. **Durumlar** önizlemeyi, **Kaydet** kaynak XML revizyonunu değiştirir. **Tuvalde taşı** aracı bağımsız öğelerin konumuna yeni bir taslak değer verir.

Servis ortak revizyonları **.fairyboard** dizininde tutar. Aynı dosya iki oturumda değiştirilirse çakışmayı gösterir. Yerel imleçleri denemek için aynı proje adresini aynı portta iki ayrı tarayıcı penceresinde aç. **?user=Ayse** ve **?user=Deniz** ile yerel imleçlere isim verebilirsin. **?role=viewer** salt okunur oturumu açar. Varsayılan başlatma bu makinenin loopback adresini kullanır.

Aynı projedeki kullanıcıların renkli imleçleri editör panellerinde görünür. Tuvalde imleçler aynı bileşen ve revizyon eşleştiğinde görünür. Ekipte biri kaydettiğinde taslaksız oturum yeni revizyonu alır, açık taslağı olan oturumda revizyon bildirimi görünür.

**Çalışma dalları** menüsünde ana projeyi veya aynı ailedeki bir dalı kaynak seçip ayrı bir Atölye çalışma alanı oluşturabilirsin. Form, kopyalanacak kayıtlı revizyonu gösterir. Dal listesinde her kopyanın kaynak adı ve revizyonu yer alır. Her dal kendi revizyonlarını, notlarını ve canlı oturumlarını tutar.

Bir dalı oluşturan düzenleyici o dalı silebilir ve proje adının yanındaki göz düğmesiyle ekip izlemesini yönetebilir. Silinen dal çalışma alanı listesinden kaldırılır ve canlı oturumları kapanır. Kaynak proje ile o daldan oluşturulmuş diğer dallar kullanılabilir. YouTrack kipinde oluşturucu doğrulanmış oturumdan alınır ve kaynak projenin erişim yetkileri dala da uygulanır.

Üst bileşen, açık sekmelerdeki ilgili şablon taslaklarını önizlemede kullanır. İlişkilerde hedefi büyüteçle seçebilir ve çöp kutusuyla hedefe bağlı kuralları tek işlemde kaldırabilirsin. **Kaydet** XML değişikliklerini revizyona ekler.

**Cihaz ve durum testi** paketin bileşenlerini seçili açar. Aramayla görünümü daraltabilir, bileşenleri tek tek seçebilir veya seçimi topluca değiştirebilirsin. Her bileşen kendi Controller durumlarını gösterir. Controller sayfası olmayan bileşenler Varsayılan durumla açılır. Seçilen cihazlar her durumun altında Safe Area ile gösterilir. Cihaz kartları kullanılabilir genişliğe göre alt sıraya geçer. Aynı çıktıyı veren durumlar sayfa adları korunarak birleştirilir. Bir karta tıkladığında düzenleyici ilgili bileşeni, cihazı ve durumu açar. **Yenile**, en son kaydedilen revizyonu mevcut pano seçimleriyle yükler.

**Önizleme ekranı** menüsünden her paketin karşılaştırma biçimini seçebilirsin.

- **Otomatik** her bileşeni paketteki en yakın ana ekranın içinde gösterir. Ana ekranı bulunmayan bileşen kendi ölçüsünde açılır. Yalnızca düğme veya etiket gibi özel bileşenler içeren paketler de karşılaştırılabilir.
- Belirli bir ekran seçersen yalnızca o ekranın içinde kullanılabilen bileşenler listelenir. Ortak şablonları kullanan diğer paketlerin ekranları da menüde bulunur.
- **Tüm bileşenler · Tek başına** düğmeler ve etiketler dahil tüm şablonları kendi ölçülerinde gösterir.
- **Proje senaryoları** yalnızca sunucuda proje ve paket kimlikleriyle eşleşen yerel karşılaştırma ayarları bulunduğunda görünür. Bu ayarlar kaynak XML’lere ve dışa aktarılan arşive eklenmez.

Web ve YouTrack aynı Atölye canlı aktarım yolunu kullanır. Gzip destekleyen izleyiciler, sahne güncellemelerini sıkıştırılmış akışta tek tek alır. Play komutları düz akışta iletilir. Ters vekilin her iki akışı da yanıtın tamamlanmasını beklemeden iletmesi gerekir.

**Ekip görünümü** menüsünden bir ekip üyesi seçerek tuvalini, bileşen sekmelerini, panel ölçülerini ve açtığı seçenek listelerini canlı izle. Sağ üstte açık bileşen ve revizyondaki etkin kişiler görünür. Katılımcılar paylaşılan görünümde klasörleri, sekmeleri ve hiyerarşiyi gezebilir, görünürlük denemeleri yapabilir ve **Play** kontrollerine tıklayabilir. Özellik değeri seçmek düzenleyici yetkisi gerektirir. Paylaşılan tıklamalar gösterimi ve gösterenin taslağını etkiler. Ortak revizyonu gösterenin **Kaydet** işlemi oluşturur. **Kendi tuvaline dön** düğmesi yerel sekmeleri ve panel düzenini geri getirir.

Takip sırasında sağ ve sol paneli ayrı ayrı kapatabilirsin. Kapalı panel paylaşılan işlemleri almayı durdurur. Yeniden açtığında gösterenin güncel paneli yüklenir. İki panel kapalıyken tuvali ve tuval imleçlerini izlemeye devam edebilirsin.

**Düzenleme** kipinde tuvale sağ tıklayarak çerçevenin içine veya dışına not ekle. İşaretçinin üzerine gelerek kısa önizlemeyi, tıklayarak tam metni aç. Ekip görünümünde gösterilen düzenleme tuvalinin notları salt okunur açılır. Bir öğeye bağlı not, cihaz profili veya yön değiştiğinde öğeyi izler. Bağlantısız eski notlar ve hedefi o anda görünmeyen notlar kayıtlı tuval koordinatında açılır.

## Yerel ağda ekip kullanımı

Atölye’yi çalıştıracak bilgisayarda proje klasöründen `node server.mjs --lan` komutunu çalıştır. Birden fazla özel IPv4 adresi varsa terminalde verilen adreslerden ekip ağındakini seçerek `node server.mjs --lan 192.168.1.25` biçiminde başlat. Gerekirse `--port 4190` ile farklı bir port seç.

Aynı alt ağdaki herkes terminalde yazan **/fairy.html** adresini, `atolye` kullanıcı adını ve başlatma sırasında üretilen parolayı kullanır. Açık bir projenin bağlantısını paylaşarak aynı çalışma alanına gir. Sunucuyu çalıştıran kişi de ortak imleçleri ve Ekip görünümünü görmek için ekip ile aynı ağ adresini kullanır. Önceden içe alınan projeler mevcut **.fairyboard** dizininden açılır. Yeni projeler tarayıcıdan içe alınabilir.

Bağlantı HTTP üzerinden kurulur ve parola, bu oturumdaki tüm projelere ortak düzenleme erişimi verir. Bu kipi güvendiğin özel ağda kullan. Windows Güvenlik Duvarı bağlantıyı engellerse Node.js için yalnızca özel ağda izin ver. Terminali `Ctrl+C` ile kapatmak paylaşımı sonlandırır. Sonraki başlatmada yeni bir parola üretilir. [Windows Güvenlik Duvarı izinleri](https://support.microsoft.com/en-us/windows/security/firewall/risks-of-allowing-apps-through-windows-firewall)

Yerel ağ kipinde tarayıcıdan FairyGUI kaynak ZIP’i indirilebilir. Sunucudaki bir klasörden içe aktarma, yerel FairyGUI yayın ve Lua seçenekleri ile YouTrack ayarları ayrı başlatma kiplerinde kullanılabilir.

## YouTrack dağıtımı

YouTrack proje sekmesindeki **FairyGUI** düğmesi, kullanıcının o projedeki yetkisini doğrular ve bağlı Atölye çalışma alanını widget çerçevesinin dışında açar. Kaynak dosyalar, revizyonlar ve ekip oturumları Atölye servisinde tutulur. [JetBrains Host API](https://www.jetbrains.com/help/youtrack/devportal/apps-host-api.html) · [HTTP işleyicileri](https://www.jetbrains.com/help/youtrack/devportal/apps-reference-http-handlers.html)

1. Yerel Atölye’de FairyGUI projesini içe al ve adresindeki `workspace` UUID’sini kaydet.
2. Aynı veri dizinini kullanan Atölye servisini bir HTTPS ters vekil arkasında çalıştır. Ters vekil, dışarıdaki `Host` başlığını yerel Node portuna iletmelidir. YouTrack sunucusu ve kullanıcıların tarayıcıları bu HTTPS adresine erişebilmelidir.
3. Atölye servisinin ortamına aşağıdaki değerleri tanımla. Örnekteki `PROJECT_ID` yerine YouTrack proje ayarlarında görünen **Project ID** değerini yaz. Project ID değişirse eşlemeyi de güncelle. [JetBrains Project API](https://www.jetbrains.com/help/youtrack/devportal/v1-Project.html)

   | Ortam değişkeni | Değer |
   | --- | --- |
   | `FAIRYBOARD_YOUTRACK_ORIGIN` | Atölye’nin HTTPS origin değeri, örneğin `https://atolye.example.org` |
   | `FAIRYBOARD_YOUTRACK_SECRET` | Ortak bağlantı anahtarı. 32 rastgele bayttan üretilen Base64URL değerini gizli ayar olarak sakla. |
   | `FAIRYBOARD_YOUTRACK_WORKSPACES` | Proje eşlemesi, örneğin `{"PROJECT_ID":"11111111-1111-1111-1111-111111111111"}` |

4. `node scripts/package-youtrack.mjs` ile `outputs/atolye-youtrack.zip` dosyasını oluştur. ZIP’i **Administration → Apps → Add app → Upload ZIP file** üzerinden yükle ve uygulamayı ilgili projeye bağla. Paket YouTrack 2026.2 ve üzeri için tanımlıdır. [JetBrains uygulama yükleme ve projeye bağlama](https://www.jetbrains.com/help/youtrack/devportal/apps-quick-start-guide.html)
5. YouTrack uygulama ayarlarında `fairyServiceOrigin` ve `fairyBridgeSecret` alanlarına servisteki değerleri gir. Proje sekmesinden düzenleyici ve izleyici oturumlarıyla açılışı doğrula. `READ_ISSUE` proje erişimi, `UPDATE_ISSUE` düzenleme yetkisi sağlar. Açılış bağlantısı tek kullanımlıktır ve Atölye kullanıcı oturumunu güvenli bir çerezle sürdürür. [JetBrains gizli uygulama ayarları](https://www.jetbrains.com/help/youtrack/devportal/app-settings.html#secret-settings)

Atölye oturumu en fazla dört saat geçerlidir. YouTrack aynı kullanıcıyı aynı proje için izleyici olarak yeniden doğruladığında servis, o proje için daha önce verdiği düzenleyici oturumlarını ve henüz kullanılmamış düzenleyici bağlantılarını iptal eder. Servis, YouTrack’teki yetki değişikliğini yeni bir doğrulama geldiğinde öğrenir.

Canlı sahne ve Play komutları `GET /api/workspaces/<id>/presence` yanıtından akış halinde gelir. Ters vekilin bu yanıtı bağlantı açıkken istemciye ilettiğini doğrula. Atölye, tamponlamayı kapatmak için `X-Accel-Buffering: no` başlığını gönderir. Nginx kuralı bu başlığı göz ardı ediyorsa presence yolu için `proxy_buffering off` kullan. [Nginx yanıt tamponlama belgeleri](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_buffering)

YouTrack oturumu sona erdiğinde taslağın bulunduğu Atölye sekmesini veya Ekran Panosu’nu açık tut. YouTrack proje sayfasını ayrı bir tarayıcı sekmesinde aç. Aynı hesapla **FairyGUI → FairyGUI’yi aç** seçeneğini kullanıp önceki Atölye sekmesine dön. Açılış bağlantısı YouTrack’in bulunduğu tarayıcı sekmesini kullanır. Atölye, sekme yeniden görünür olduğunda veya ağ bağlantısı geri geldiğinde oturumu kontrol eder. **Yeniden bağlan** düğmesiyle kontrolü elle de başlatabilirsin. Düzenleyicide önceki Ekip Görünümü seçimi güncel yayına yeniden bağlanır. Ekipte yeni bir revizyon varsa Atölye taslağını korur ve yeni revizyonu bildirir. Ekran Panosu açık revizyonu, filtreleri ve yakınlaştırmayı koruyarak önizlemeleri yeniden yükler.

Ortak bağlantı anahtarını değiştirirken yeni değeri hem `FAIRYBOARD_YOUTRACK_SECRET` hem de YouTrack’teki `fairyBridgeSecret` ayarına gir. Açık taslakların aynı hesapla yeniden bağlanabilmesi için önceki değeri servis ortamında geçici olarak `FAIRYBOARD_YOUTRACK_PREVIOUS_SECRET` değişkeninde tut. Yeni oturum yalnızca güncel anahtarla açılır. Açık sekmeler yeniden bağlandıktan sonra önceki değeri servis ortamından kaldır. Servis yeniden başlatıldığında kullanıcıların Atölye’yi YouTrack üzerinden yeniden açması gerekir.

## FairyGUI Editor’a aktarım

**FairyGUI projesi → Proje ZIP’ini indir** seçili revizyonun düzenlenebilir proje ağacını indirir. ZIP’i yeni bir klasöre çıkar ve içindeki **.fairy** dosyasını FairyGUI Editor’da aç. **Bileşen paketini indir**, aynı pakette çözülebilen kaynakları **.fairypackage** olarak hazırlar. **Kaynak paketi aç** bu tek paket biçimini bağımsız bir Atölye projesi olarak içe alır.

İsteğe bağlı Unity çıktısı için **--editor**, projenin yerel ve güvenilen Lua üreticisini de çalıştırmak için **--lua-plugin** ile başlat.

    node server.mjs --source "C:\Projects\MyFairyGUIProject" --editor "C:\Tools\FairyGUI-Editor\FairyGUI-Editor.exe" --lua-plugin "C:\Projects\MyFairyGUIProject\plugins\gencode-lua"

Unity yayın işleri **.fairyboard/native** içindeki ayrı revizyon kopyasında çalışır. Komut satırı yayını FairyGUI Editor Professional gerektirir. Lua çıktısı yapılandırılan eklenti ağacının kaynak revizyonuyla eşleştiği işlerde üretilir.

Tarayıcı önizlemesi tasarıma ve kaynak düzenlemelerine yönelik. Nihai görünüm ve oyun içi davranış için FairyGUI Editor ve hedef Unity SDK’sında doğrulama yapılır.

Editörün yerleşik önizleme yazı tipi Adobe Source Han Sans CN Medium 1.000, Copyright © 2014 Adobe Systems Incorporated. All Rights Reserved. [Apache 2.0 lisansı](widgets/studio/source-han-sans-cn-medium-license.txt)

TrueType gliflerini önizleme için rasterize eden modül, FreeType 2.15.0 kullanır. [FreeType lisansı](widgets/studio/freetype-license.txt) · [Kaynak](https://www.freetype.org/download.html)

Portions of this software are copyright © 2026 The FreeType Project (www.freetype.org). All rights reserved.
