// The sale texts used while the HQ fields (Biletler → Ayarlar → Satış metinleri) are still empty.
// They say the same as the site's legal pages; what is typed in HQ always replaces them.
export const LEGAL_DEFAULTS = {
  seller: 'Ofir Maya · More Life Events\nLevazım Mah. Yazgülü Sk. Nazlı Apt. No: 3A İç Kapı No: 9, Beşiktaş / İstanbul\nVergi Dairesi: Beşiktaş · Vergi Kimlik No: 6130505040\nTelefon: +90 530 170 27 97\ninfo@morelife.events',
  refundPolicy: [
    'Cayma hakkı: Etkinlik biletleri, belirli bir tarihte yapılması gereken ve boş zamanın eğlence amacıyla değerlendirilmesine ilişkin bir hizmettir. Mesafeli Sözleşmeler Yönetmeliği’nin 15. maddesi uyarınca bu satışlarda 14 günlük cayma hakkı bulunmaz; satın alınan biletler bu nedenle kural olarak iade edilmez ve değiştirilmez.',
    'Etkinliğin iptali: Etkinlik More Life tarafından iptal edilirse ödediğiniz tutarın tamamı, ödemeyi yaptığınız karta iade edilir. İade en geç 14 gün içinde başlatılır; tutarın hesabınıza yansıması bankanıza bağlı olarak birkaç iş günü sürebilir.',
    'Erteleme veya mekân değişikliği: Biletiniz yeni tarihte geçerlidir. Yeni tarihe katılamayacaksanız, yeni tarihin duyurulmasından itibaren 14 gün içinde iade talep edebilirsiniz.',
    'İsim değişikliği: Etkinlikte açık olduğu sürece biletinizi sipariş sayfanızdan ücretsiz olarak başka birinin adına devredebilirsiniz.',
    'Yeniden satış: Biletleri tükenen ve yeniden satışın açık olduğu etkinliklerde biletinizi sipariş sayfanızdan satışa çıkarabilirsiniz. Bilet başka bir misafire satılırsa bilet bedeli ödeme yaptığınız karta iade edilir; hizmet bedeli iade edilmez.',
    'Masa depozitosu: Masa talebinde ödenen depozito etkinlik gecesi hesabınızdan düşülür. Etkinlikten en az 48 saat önce iptal ederseniz depozitonun tamamı iade edilir; daha sonraki iptallerde iade yapılmaz.',
    'Teslimat: Biletler elektroniktir. Ödeme onaylandığı anda QR kodlu biletiniz sipariş sayfanızda görüntülenir ve e-posta adresinize gönderilir; fiziksel gönderim yapılmaz, teslimat ücreti alınmaz.'
  ].join('\n\n'),
  terms: [
    '1. Taraflar: Satıcı, yukarıda bilgileri yer alan More Life’tır. Alıcı, morelife.events üzerinden sipariş veren ve sipariş sırasında adı, e-posta adresi ve telefon numarası kaydedilen kişidir.',
    '2. Konu: Bu sözleşme, Alıcı’nın morelife.events üzerinden elektronik ortamda sipariş verdiği etkinlik biletlerinin ve masa depozitolarının satışı ile ifasına ilişkin olarak, 6502 sayılı Tüketicinin Korunması Hakkında Kanun ve Mesafeli Sözleşmeler Yönetmeliği uyarınca tarafların hak ve yükümlülüklerini düzenler.',
    '3. Hizmetin nitelikleri ve fiyat: Etkinliğin adı, tarihi, saati ve mekânı; bilet türü ve adedi; vergiler dâhil birim fiyat, varsa hizmet bedeli ve ödenecek toplam tutar, ödeme öncesinde sipariş özetinde gösterilir ve sipariş onay e-postasında yer alır. Bu bilgiler sözleşmenin ayrılmaz parçasıdır.',
    '4. Ödeme: Ödeme, ödeme kuruluşu iyzico’nun güvenli ödeme sayfasında banka veya kredi kartıyla yapılır. Kart bilgileri Satıcı’ya iletilmez ve Satıcı tarafından saklanmaz. Ödeme tamamlanmadan sipariş kesinleşmez ve bilet ayrılmış sayılmaz.',
    '5. İfa ve teslimat: Bilet elektroniktir. Ödemenin onaylanmasıyla birlikte QR kodlu bilet oluşturulur, sipariş sayfasında görüntülenir ve Alıcı’nın e-posta adresine gönderilir; fiziksel teslimat yapılmaz. Hizmet, etkinliğin belirtilen tarih ve mekânda gerçekleştirilmesi ve geçerli biletle girişin sağlanmasıyla ifa edilir.',
    '6. Cayma hakkı: Sözleşme konusu hizmet, belirli bir tarihte yapılması gereken ve boş zamanın eğlence amacıyla değerlendirilmesine ilişkin bir hizmettir. Mesafeli Sözleşmeler Yönetmeliği’nin 15. maddesi uyarınca Alıcı’nın cayma hakkı bulunmamaktadır. Alıcı, siparişi onaylamadan önce bu konuda bilgilendirildiğini kabul eder.',
    '7. İptal, erteleme ve iade: Etkinliğin iptali, ertelenmesi, bilet devri, yeniden satış ve masa depozitosuna ilişkin koşullar iade ve iptal koşullarında yer alır ve bu sözleşmenin parçasıdır. İadeler, ödemenin yapıldığı karta yapılır.',
    '8. Alıcı’nın yükümlülükleri: Alıcı, verdiği bilgilerin doğru olduğunu ve etkinlik için belirtilen yaş sınırını karşıladığını kabul eder. Etkinliğe giriş, geçerli bilet ve gerektiğinde kimlik ibrazıyla yapılır. Mekânın giriş, güvenlik ve davranış kuralları geçerlidir; bu kurallara uymayan kişiler etkinliğe alınmayabilir veya etkinlikten çıkarılabilir, bu durumda iade yapılmaz. Bilet, ticari amaçla veya üzerindeki bedelin üstünde bir fiyatla üçüncü kişilere satılamaz. Programda, sahne saatlerinde ve sanatçı kadrosunda zorunlu hâllerde değişiklik olabilir.',
    '9. Mücbir sebep: Doğal afet, salgın, resmî makam kararı, sanatçının sağlık durumu gibi tarafların kontrolü dışındaki hâllerde etkinlik ertelenebilir veya iptal edilebilir. Bu durumda 7. madde uygulanır.',
    '10. Kişisel veriler: Alıcı’nın kişisel verileri morelife.events/gizlilik adresindeki Gizlilik Sözleşmesi’nde açıklanan şekilde işlenir.',
    '11. Uyuşmazlıkların çözümü: Bu sözleşmeden doğan uyuşmazlıklarda, Ticaret Bakanlığı’nca her yıl ilan edilen parasal sınırlar dâhilinde Alıcı’nın yerleşim yerindeki veya hizmeti satın aldığı yerdeki Tüketici Hakem Heyetleri ile Tüketici Mahkemeleri yetkilidir.',
    '12. Yürürlük: Alıcı, ödeme öncesinde bu sözleşmeyi ve morelife.events/on-bilgilendirme adresindeki Ön Bilgilendirme Formu’nu okuduğunu, satış koşullarını kabul ettiğini elektronik ortamda onaylar. Sözleşme, ödemenin onaylandığı anda kurulur; onay tarihi siparişle birlikte kaydedilir.'
  ].join('\n\n')
};
