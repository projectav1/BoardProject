const importedProjectMessage = 'FairyGUI projesi içe aktarıldı';

// Source validators and publish jobs retain their existing messages. Translate them at the API boundary.
const english = new Map([
  ['Dosya yolu FairyGUI proje köküne ait olmalı.', 'The file path must be within the FairyGUI project root.'],
  ['Çalışma alanı adı 1–120 karakter olmalı.', 'The workspace name must be 1–120 characters long.'],
  ['Revizyon pozitif bir tam sayı olmalı.', 'The revision must be a positive integer.'],
  ['Bu servis yalnızca yerel Atölye oturumuna açıktır.', 'This service is available only to the local Studio session.'],
  ['Kullanıcı adı geçersiz.', 'The user name is invalid.'],
  ['Dosya veya istek boyutu sınırı aşıldı.', 'The file or request exceeds the size limit.'],
  ['İstek JSON biçiminde olmalı.', 'The request must be in JSON format.'],
  ['İstek sıkıştırması desteklenmiyor.', 'The request compression format is unsupported.'],
  ['JSON okunamadı.', 'Could not read the JSON.'],
  ['JSON nesnesi bekleniyor.', 'Expected a JSON object.'],
  ['Proje en fazla 10.000 dosya ve 1 GiB olabilir.', 'The project can contain at most 10,000 files and 1 GiB of data.'],
  ['Kaynak klasörün dışındaki dosya açılmadı.', 'The file could not be opened because it is outside the source folder.'],
  ['Aynı ada çözümlenen proje dosyaları var.', 'Some project file paths resolve to the same name.'],
  ['Kaynak dosya türü veya boyutu desteklenmiyor.', 'The source file type or size is unsupported.'],
  ['FairyGUI kaynağı içe aktarma sırasında değişti.', 'The FairyGUI source changed during import.'],
  ['Kaynak dosya bulunamadı.', 'The source file was not found.'],
  ['FairyGUI projesi okunamadı.', 'Could not read the FairyGUI project.'],
  ['Revizyon, işlem kimliği ve dosya listesi gerekli.', 'The revision, operation ID, and file list are required.'],
  ['Değişiklik açıklaması 1–300 karakter olmalı.', 'The change description must be 1–300 characters long.'],
  ['Dosya özeti geçersiz.', 'The file hash is invalid.'],
  ['Bir dosya aynı istekte birden fazla kez değiştirilemez.', 'Each file may be edited only once per request.'],
  ['Dosya için geçerli düzenleme işlemleri gerekli.', 'Valid edit operations are required for the file.'],
  ['Yeni dosya geçerli bir FairyGUI bileşen tanımı olmalı.', 'The new file must be a valid FairyGUI component definition.'],
  ['Ayarlar için geçerli bir JSON değişikliği gerekli.', 'The settings update must contain valid JSON.'],
  ['Bu dosyada XML düzenleme desteklenmiyor.', 'This file does not support XML editing.'],
  ['Kaynak düzenleme işlemi geçersiz.', 'The source edit operation is invalid.'],
  ['Yeni bileşen ve paket kaydı aynı işlemde eklenmeli.', 'Add the new component and its package entry in the same operation.'],
  ['Paket kaynak kaydı geçersiz.', 'The package resource registry is invalid.'],
  ['Bileşen tanımı ve paket kaydı birlikte değiştirilmeli.', 'Edit the component definition and its package entry together.'],
  ['Paket kimliği değiştirilemez.', 'The package ID cannot be changed.'],
  ['Bileşen dosyası paket kaydı ve benzersiz kaynak kimliğiyle eşleşmeli.', 'The component file must match its package entry and unique resource ID.'],
  ['Kaynak kimliği pakette zaten kullanılıyor.', 'The resource ID is already in use in this package.'],
  ['Bu işlem paketin diğer kayıtlarını değiştiremez.', 'This operation cannot change other package entries.'],
  ['FairyGUI bileşeni paket kaydıyla doğrulanamadı.', 'Could not validate the FairyGUI component against its package entry.'],
  ['Bileşen XML kökü component olmalı.', 'The component XML must have a component root element.'],
  ['Bileşenin bir nesne listesi olmalı.', 'The component must contain a single object list.'],
  ['Bileşen nesnelerinin kimlikleri benzersiz olmalı.', 'Object IDs must be unique within the component.'],
  ['FairyGUI değişikliği uygulanamadı.', 'Could not apply the FairyGUI change.'],
  ['Görsel değişikliği başlığı ve kaynak biçimi gerekli.', 'The image update header and source format are required.'],
  ['Görsel değişikliği okunamadı.', 'Could not read the image update.'],
  ['Görsel revizyonu ve kaynak özetleri gerekli.', 'The image revision and resource hashes are required.'],
  ['İçe aktarma oturumu bulunamadı.', 'The import session was not found.'],
  ['Sunucuda seçili bir FairyGUI kaynağı yok.', 'No FairyGUI source is selected on the server.'],
  ['Yapılandırılmış FairyGUI kaynağı bulunamadı.', 'The configured FairyGUI source was not found.'],
  ['Bu çalışma alanı için gerekli izin yok.', 'You do not have the required permission for this workspace.'],
  ['YouTrack oturumu gerekli. Atölye’yi YouTrack proje sekmesinden yeniden açın.', 'A YouTrack session is required. Reopen Atölye from the YouTrack project tab.'],
  ['YouTrack hesabı değişti. Devam etmek için önceki hesabınızla Atölye’yi açın.', 'The YouTrack account has changed. Open Atölye with the previous account to continue.'],
  ['Önce açık içe aktarma oturumlarını tamamlayın.', 'Finish the open import sessions first.'],
  ['İçe aktarma kimliği geçersiz.', 'The import ID is invalid.'],
  ['İçe aktarma oturumu meşgul.', 'The import session is busy.'],
  ['Aynı proje yolu farklı içerikle gönderildi.', 'The same project path was submitted with different content.'],
  ['Önce dosya yüklemelerinin bitmesini bekleyin.', 'Wait for the file uploads to finish.'],
  ['İşlem bulunamadı.', 'The operation was not found.'],
  ['Notlar bir FairyGUI bileşenine bağlanır.', 'Notes must be linked to a FairyGUI component.'],
  ['Not metni veya tuval konumu geçersiz.', 'The note text or canvas position is invalid.'],
  ['Not kimliği geçersiz.', 'The note ID is invalid.'],
  ['İşlem desteklenmiyor.', 'The operation is unsupported.'],
  ['Bileşen yolu XML olmalı.', 'The component path must point to an XML file.'],
  ['Bileşen XML dosyası okunamadı.', 'Could not read the component XML file.'],
  ['Yayın revizyonu veya FairyGUI dalı geçersiz.', 'The publish revision or FairyGUI branch is invalid.'],
  ['FairyGUI yayın işi bulunamadı.', 'The FairyGUI publish job was not found.'],
  ['Yayın dosyası bulunamadı.', 'The published file was not found.'],
  ['Atölye işlemi tamamlanamadı.', 'Could not complete the Studio operation.'],
  ['Çalışma alanı bulunamadı.', 'The workspace was not found.'],
  ['Bu revizyon bulunamadı.', 'This revision was not found.'],
  ['Dosya bu revizyonda bulunamadı.', 'The file was not found in this revision.'],
  ['Aynı işlem kimliği farklı bir değişiklikle kullanılmış.', 'This operation ID was already used for a different change.'],
  ['Dosya başka bir revizyonda değişti. Değişiklikler kaydedilmedi.', 'The file changed in another revision. Your changes were not saved.'],
  ['Bağlantılar incelenirken proje revizyonu değişti.', 'The project revision changed while its references were being checked.'],

  ['XML metni geçersiz karakter içeriyor.', 'The XML text contains an invalid character.'],
  ['Geçersiz XML karakter başvurusu', 'Invalid XML character reference'],
  ['XML adı bekleniyor', 'Expected an XML name'],
  ['Kapanmamış XML bloğu', 'Unclosed XML block'],
  ['Kök öğesi dışında XML metni', 'XML text outside the root element'],
  ['Geçersiz XML metni', 'Invalid XML text'],
  ['Geçersiz XML açıklaması', 'Invalid XML comment'],
  ['CDATA kök öğesinin içinde olmalı', 'CDATA must be inside the root element'],
  ['Geçersiz XML işlem talimatı', 'Invalid XML processing instruction'],
  ['Geçersiz XML bildirimi', 'Invalid XML declaration'],
  ['DTD ve dış varlıklar desteklenmiyor', 'DTDs and external entities are unsupported'],
  ['XML kapanış etiketi eşleşmedi', 'The XML closing tag does not match'],
  ['XML dosyasında birden çok kök öğe var', 'The XML file contains multiple root elements'],
  ['XML öğe derinliği çok büyük', 'XML element nesting is too deep'],
  ['XML öznitelikleri arasında boşluk bekleniyor', 'Expected whitespace between XML attributes'],
  ['Yinelenen XML özniteliği', 'Duplicate XML attribute'],
  ['XML öznitelik değeri bekleniyor', 'Expected an XML attribute value'],
  ['XML özniteliği tırnak içinde olmalı', 'The XML attribute must be quoted'],
  ['Kapanmamış XML özniteliği', 'Unclosed XML attribute'],
  ['Geçersiz XML öznitelik değeri', 'Invalid XML attribute value'],
  ['Kapanmamış XML açılış etiketi', 'Unclosed XML opening tag'],
  ['Eksik XML kök öğesi veya kapanış etiketi', 'Missing XML root element or closing tag'],
  ['XML düzenleme işlemleri dizi olmalı.', 'XML edit operations must be an array.'],
  ['Bilinmeyen XML düzenleme işlemi.', 'Unknown XML edit operation.'],
  ['XML kök öğesi taşınamaz.', 'The XML root element cannot be moved.'],
  ['XML öğesi aynı üst öğe içinde taşınmalı.', 'Move the XML element within the same parent.'],
  ['XML kök öğesi kaldırılamaz.', 'The XML root element cannot be removed.'],
  ['XML yapısal işlemleri çakışıyor.', 'The structural XML operations conflict.'],
  ['Geçersiz XML özniteliği.', 'Invalid XML attribute.'],
  ['XML öznitelik işlemleri çakışıyor.', 'The XML attribute operations conflict.'],
  ['Mevcut FairyGUI kimliği değiştirilemez.', 'An existing FairyGUI ID cannot be changed.'],
  ['Eklenecek XML metni eksik.', 'The XML text to insert is missing.'],
  ['Tek bir XML öğesi eklenebilir.', 'Insert a single XML element.'],
  ['XML kaynak düzenlemeleri çakışıyor.', 'The XML source edits overlap.'],
  ['Cihaz profili ölçüleri geçersiz.', 'The device profile dimensions are invalid.'],
  ['Cihaz profili güvenli alanı geçersiz.', 'The device profile safe area is invalid.'],
  ['Cihaz profili güvenli alanı ekran dışında.', 'The device profile safe area extends outside the screen.'],
  ['FairyGUI dosya yolu geçersiz.', 'The FairyGUI file path is invalid.'],
  ['Kaynak dosyası adı geçersiz.', 'The resource filename is invalid.'],
  ['Tek bir FairyGUI proje kökü seçilmeli.', 'Select a single FairyGUI project root.'],
  ['FairyGUI proje tanımı geçersiz.', 'The FairyGUI project definition is invalid.'],
  ['Paket tanımı bulunamadı.', 'The package definition was not found.'],
  ['Paket kimliği eksik veya geçersiz.', 'The package ID is missing or invalid.'],
  ['Dalın ana paket kaydı bulunamadı.', 'The base package registry for this branch was not found.'],
  ['Bileşen kökü bulunamadı.', 'The component root element was not found.'],

  ['Görsel FairyGUI paketinde olmalı.', 'The image must belong to a FairyGUI package.'],
  ['Yeni dosya kaynakla aynı biçimde geçerli bir görsel olmalı. Önizleme sınırı 16 megapiksel.', 'Use a valid image in the same format as the source. The preview limit is 16 megapixels.'],
  ['TGA görseli çözümlenemedi veya önizleme sınırını aşıyor.', 'The TGA image could not be decoded or exceeds the preview size limit.'],
  ['Yayın için kullanılan TGA görseli geçersiz veya desteklenmiyor.', 'A TGA image used for publishing is invalid or unsupported.'],
  ['Geçersiz FairyGUI paket kaydı.', 'Invalid FairyGUI package registry.'],
  ['Paket kaynak listesi bulunamadı.', 'The package resource list was not found.'],
  ['Görselin benzersiz paket kaydı bulunamadı.', 'Could not find a unique package entry for the image.'],
  ['Görsel ayarları geçersiz.', 'The image settings are invalid.'],
  ['SVG boyutları pozitif tam sayı olmalı ve önizleme sınırını aşmamalı.', 'SVG dimensions must be positive integers within the preview limit.'],
  ['Ölçek, kalite veya atlas ayarı geçersiz.', 'The scale, quality, or atlas setting is invalid.'],
  ['Dilim dikdörtgeni görselin içinde kalmalı.', 'The slice rectangle must fit inside the image.'],
  ['Kaynak paketi boyut veya dosya sayısı sınırını aşıyor. Proje ZIP’i kullanılabilir.', 'The resource package exceeds the size or file-count limit. Use the project ZIP.'],
  ['Kaynak paketindeki dosya yolu güvenli değil.', 'The resource package contains an unsafe file path.'],
  ['Kaynak paketi XML dosyası okunamadı.', 'Could not read the resource package XML file.'],
  ['Kaynak türü veya dosya uzantısı desteklenmiyor.', 'The resource type or file extension is unsupported.'],
  ['Kaynak dosyası paket kaydının üzerine yazamaz.', 'A resource file cannot overwrite the package registry.'],
  ['Kaynak paketi yinelenen veya çakışan bir yol içeriyor.', 'The resource package contains a duplicate or conflicting path.'],
  ['Kaynak paketi tek bir FairyGUI paket kaydı içermeli.', 'The resource package must contain a single FairyGUI package registry.'],
  ['Paket kaydındaki kaynak sayısı geçersiz.', 'The resource count in the package registry is invalid.'],
  ['Paket kaydında yinelenen veya geçersiz kaynak kimliği var.', 'The package registry contains a duplicate or invalid resource ID.'],
  ['Bileşen dosyası component kökü içermeli.', 'The component file must contain a component root element.'],
  ['Bileşen başka bir paketteki kaynağı kullanıyor. Tam proje ZIP’ini kullanın.', 'The component uses a resource from another package. Use the full project ZIP.'],
  ['Bileşenin kaynak bağımlılığı çözülemedi. Tam proje ZIP’ini kullanın.', 'Could not resolve a resource dependency of this component. Use the full project ZIP.'],
  ['Dışa aktarmak için bir FairyGUI bileşeni seçin.', 'Select a FairyGUI component to export.'],
  ['Dal kaynakları tam proje ZIP’iyle taşınabilir.', 'Use the full project ZIP to transfer branch resources.'],
  ['Bileşenin paket kaydı bulunamadı.', 'The package entry for the component was not found.'],
  ['Paketin kayıtlı kaynak dosyası bulunamadı.', 'The registered package resource file was not found.'],
  ['Paketin kaynak kaydı bulunamadı.', 'The package resource registry was not found.'],
  ['Paketin kaynak kaydı geçersiz.', 'The package resource registry is invalid.'],
  ['Seçilen dosyalar paket kaydıyla eşleşmiyor.', 'The selected files do not match the package registry.'],
  ['Kaynak paketi baytları okunamadı.', 'Could not read the resource package.'],
  ['ZIP yapısı eksik veya desteklenmiyor.', 'The ZIP structure is incomplete or unsupported.'],
  ['ZIP içinde çakışan veya özel türde bir dosya var.', 'The ZIP contains a conflicting path or a special file entry.'],
  ['ZIP içindeki dosya açılamadı.', 'Could not open the file in the ZIP.'],
  ['ZIP içindeki dosyanın CRC doğrulaması başarısız.', 'The file in the ZIP failed its CRC check.'],
  ['Paket XML dosyası UTF-8 değil.', 'The package XML file is not encoded as UTF-8.'],
  ['ZIP kökünde package.xml bulunamadı.', 'package.xml was not found at the root of the ZIP.'],
  ['ZIP içeriği package.xml kaynak kayıtlarıyla eşleşmiyor.', 'The ZIP contents do not match the resources in package.xml.'],
  ['ZIP içinde paket kaydına ait olmayan bir klasör var.', 'The ZIP contains a folder outside the package registry.'],
  ['İçe aktarılan kaynak yolu çok uzun.', 'The imported resource path is too long.'],

  ['FairyGUI yayını sırada.', 'The FairyGUI publish job is queued.'],
  ['FairyGUI Editor yayın kopyası işleniyor.', 'FairyGUI Editor is processing the publish copy.'],
  ['FairyGUI Editor yayınlama süresini aştı.', 'FairyGUI Editor timed out while publishing.'],
  ['FairyGUI paketleri ve Lua yayın dosyaları doğrulandı.', 'The FairyGUI packages and generated Lua files were verified.'],
  ['FairyGUI paketleri ve yayın dosyaları doğrulandı.', 'The FairyGUI packages and published files were verified.'],
  ['Paket, bileşen ya da kod üretim ayarları güvenli Lua çıktısı için uygun değil.', 'The package, component, or code generation settings are incompatible with safe Lua output.'],
  ['Güvenilir yerel gencode-lua klasörü yapılandırılmadı.', 'The trusted local gencode-lua folder is not configured.'],
  ['Revizyondaki gencode-lua dosyaları güvenilir yerel eklentiyle birebir eşleşmiyor.', 'The gencode-lua files in this revision do not exactly match the trusted local plugin.'],
  ['FairyGUI yayın ayarları okunamadı.', 'Could not read the FairyGUI publish settings.'],
  ['FairyGUI Editor işlemi başlatılamadı.', 'Could not start FairyGUI Editor.'],
  ['Üretilen Lua dosyalarından biri okunamadı.', 'Could not read one of the generated Lua files.'],
  ['FairyGUI proje dosyası yolu geçersiz.', 'The FairyGUI project file path is invalid.'],
  ['FairyGUI proje dosyası yolu yineleniyor.', 'The FairyGUI project contains a duplicate file path.'],
  ['Yayın kopyası geçerli bir Unity FairyGUI projesi olarak doğrulanamadı.', 'Could not validate the publish copy as a Unity FairyGUI project.'],
  ['Yayınlanacak FairyGUI dalı bulunamadı.', 'The FairyGUI branch to publish was not found.'],
  ['Yayın için kullanılan dil dosyaları proje kopyasında bulunmalı.', 'The language files used for publishing must be inside the project copy.'],
  ['Paket yayın adı proje klasörünün dışında bir yol içeriyor.', 'The package publish name includes a path outside the project folder.'],
  ['Yapılandırılan FairyGUI Editor dosyası bulunamadı.', 'The configured FairyGUI Editor executable was not found.'],
  ['Yerel yayın klasörü doğrudan Atölye veri dizininde olmalı.', 'The local publish folder must be directly inside the Studio data directory.'],
  ['Yerel yayın klasörü geçersiz.', 'The local publish folder is invalid.'],
  ['Komut satırıyla yayınlama için FairyGUI Editor Professional lisansı gerekiyor.', 'Command-line publishing requires a FairyGUI Editor Professional license.'],
  ['FairyGUI Editor yayın sırasında hata bildirdi.', 'FairyGUI Editor reported a publishing error.'],
  ['FairyGUI Editor beklenen paket ve atlas çıktısını üretmedi.', 'FairyGUI Editor did not produce the expected packages and atlases.'],
  ['FairyGUI Editor doğrulanabilir bir Lua Designer dosyası üretmedi.', 'FairyGUI Editor did not produce a verifiable Lua Designer file.'],
  ['Yerel FairyGUI yayın kopyası hazırlanamadı veya yayın çalıştırılamadı.', 'Could not prepare the local FairyGUI publish copy or run publishing.'],
  [importedProjectMessage, 'FairyGUI project imported']
]);

const projectPathMessage = 'FairyGUI dosya yolu proje içinde olmalı: ';
const messagePrefixes = new Map([
  [projectPathMessage, 'The FairyGUI file path must be within the project: '],
  ['XML öğesi bulunamadı: ', 'XML element not found: '],
  ['Yinelenen FairyGUI dosya yolu: ', 'Duplicate FairyGUI file path: '],
  ['Kaynak kimliği geçersiz veya birden çok kez kaydedilmiş: ', 'Invalid or duplicate resource ID: '],
  ['Paket kaynağının dosyası bulunamadı: ', 'Package resource file not found: '],
  ['FairyGUI kaynak URL’si bulunamadı: ', 'FairyGUI resource URL not found: '],
  ['Kaynak kimliği bulunamadı: ', 'Resource ID not found: ']
]);

export function apiLanguage(header) {
  const value = Array.isArray(header) ? header.join(',') : header;
  if (typeof value !== 'string') return 'en';
  let language = 'en';
  let priority = 0;
  for (const choice of value.split(',')) {
    const [tag, ...params] = choice.trim().split(';');
    const match = /^(tr|en)(?:-[a-z0-9]{1,8})*$/i.exec(tag.trim());
    if (!match) continue;
    const quality = params.find(param => /^\s*q\s*=/i.test(param));
    const weight = quality ? Number(/^\s*q\s*=\s*([0-9.]+)\s*$/i.exec(quality)?.[1]) : 1;
    if (weight > priority && weight <= 1) {
      language = match[1].toLowerCase();
      priority = weight;
    }
  }
  return language;
}

function englishMessage(message) {
  if (typeof message !== 'string') return message;
  if (english.has(message)) return english.get(message);
  const location = /^(.*) \(XML konumu (\d+)\)\.$/s.exec(message);
  if (location && english.has(location[1])) return english.get(location[1]) + ' (XML position ' + location[2] + ').';
  for (const [prefix, translation] of messagePrefixes) {
    if (message.startsWith(prefix)) return translation + message.slice(prefix.length);
  }
  return message;
}

function resourcePathWarning({ path, message }) {
  const filename = ': Kaynak dosyası adı geçersiz.';
  if (message.endsWith(filename)) return message.slice(0, -filename.length) + ': ' + english.get(filename.slice(2));
  const folder = path.slice(0, path.lastIndexOf('/'));
  const separator = message.indexOf(': ' + projectPathMessage + folder + '/');
  if (separator >= 0) return message.slice(0, separator + 2) + englishMessage(message.slice(separator + 2));
  return message;
}

export function localizedError(body, language) {
  if (language === 'tr') return body;
  return {
    ...body,
    message: englishMessage(body.message),
    ...(typeof body.detail === 'string' && { detail: englishMessage(body.detail) })
  };
}

export function localizedWarnings(warnings, language) {
  if (language === 'tr') return warnings;
  return warnings.map(warning => ({
    ...warning,
    message: warning.code === 'invalid-resource-path' ? resourcePathWarning(warning) : englishMessage(warning.message)
  }));
}

export function localizedJob(job, language) {
  return language === 'tr' ? job : { ...job, message: englishMessage(job.message) };
}

export function localizedHistory(revisions, language) {
  if (language === 'tr') return revisions;
  return revisions.map(row => row.revision === 1 && row.message === importedProjectMessage
    ? { ...row, message: english.get(importedProjectMessage) } : row);
}
