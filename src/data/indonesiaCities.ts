export interface IndonesiaCityPreset {
  id: string;
  nama: string;
  provinsi: string;
  latitude: number;
  longitude: number;
  tzOffsetHours: 3 | 7 | 8 | 9;
  tzLabel: 'WIB' | 'WITA' | 'WIT' | 'WAS';
  /** Approximate magnetic declination in degrees East (+) / West (-) for epoch 2025–2026 (WMM reference) */
  declinationDeg: number;
}

/**
 * Standar Resmi Penentuan Arah Kiblat di Indonesia:
 * Fatwa MUI Nomor 05 Tahun 2010 tentang Arah Kiblat (1 Juli 2010)
 * dan Koordinat WGS84 Ka'bah oleh Ditjen Bimas Islam / SIHAT Kemenag RI.
 */
export const MUI_QIBLA_REFERENCE = {
  fatwaNomor: 'Fatwa MUI No. 05 Tahun 2010',
  fatwaTanggal: '1 Juli 2010',
  fatwaRingkasan:
    'Kiblat bagi orang yang melihat Ka’bah adalah menghadap bangunan Ka’bah (’ainul ka’bah). Bagi yang tidak melihatnya, kiblat adalah menghadap ke arah Ka’bah (jihat al-ka’bah) melalui lintasan terdekat (lingkaran besar). Karena letak geografis Indonesia di sebelah timur dan serong selatan dari Ka’bah, arah kiblat umat Islam Indonesia adalah Barat Laut.',
  revisiDari: 'Fatwa MUI No. 03 Tahun 2010',
  kaabah: {
    nama: 'Ka’bah, Masjidil Haram, Makkah',
    latitude: 21.422511, // 21° 25' 21.04" LU (WGS84 / SIHAT Kemenag RI)
    longitude: 39.826203, // 39° 49' 34.33" BT (WGS84 / SIHAT Kemenag RI)
    latitudeDms: '21° 25′ 21,04″ LU',
    longitudeDms: '39° 49′ 34,33″ BT'
  },
  metode: 'Trigonometri Bola (Lingkaran Besar / Great Circle) — Standar Ilmu Falak Kemenag RI & MUI',
  datum: 'WGS84 (World Geodetic System 1984)'
} as const;

export const DEFAULT_CITY_ID = 'dki-jakarta';

/**
 * 38 ibu kota provinsi di Indonesia (WIB, WITA, WIT) beserta koordinat pusat kota resmi
 * untuk referensi cepat arah kiblat nasional dari Sabang sampai Merauke.
 */
export const INDONESIA_CITY_PRESETS: readonly IndonesiaCityPreset[] = [
  // Sumatra (WIB)
  { id: 'aceh', nama: 'Banda Aceh', provinsi: 'Aceh', latitude: 5.54829, longitude: 95.323753, tzOffsetHours: 7, tzLabel: 'WIB', declinationDeg: -0.6 },
  { id: 'sumut', nama: 'Medan', provinsi: 'Sumatera Utara', latitude: 3.595196, longitude: 98.672226, tzOffsetHours: 7, tzLabel: 'WIB', declinationDeg: -0.4 },
  { id: 'sumbar', nama: 'Padang', provinsi: 'Sumatera Barat', latitude: -0.947083, longitude: 100.417181, tzOffsetHours: 7, tzLabel: 'WIB', declinationDeg: -0.1 },
  { id: 'riau', nama: 'Pekanbaru', provinsi: 'Riau', latitude: 0.507068, longitude: 101.447779, tzOffsetHours: 7, tzLabel: 'WIB', declinationDeg: -0.1 },
  { id: 'kepri', nama: 'Tanjung Pinang', provinsi: 'Kepulauan Riau', latitude: 0.918824, longitude: 104.45598, tzOffsetHours: 7, tzLabel: 'WIB', declinationDeg: 0.2 },
  { id: 'jambi', nama: 'Jambi', provinsi: 'Jambi', latitude: -1.610123, longitude: 103.61312, tzOffsetHours: 7, tzLabel: 'WIB', declinationDeg: 0.3 },
  { id: 'sumsel', nama: 'Palembang', provinsi: 'Sumatera Selatan', latitude: -2.976074, longitude: 104.775431, tzOffsetHours: 7, tzLabel: 'WIB', declinationDeg: 0.4 },
  { id: 'babel', nama: 'Pangkal Pinang', provinsi: 'Kep. Bangka Belitung', latitude: -2.131627, longitude: 106.11693, tzOffsetHours: 7, tzLabel: 'WIB', declinationDeg: 0.5 },
  { id: 'bengkulu', nama: 'Bengkulu', provinsi: 'Bengkulu', latitude: -3.792845, longitude: 102.260764, tzOffsetHours: 7, tzLabel: 'WIB', declinationDeg: 0.2 },
  { id: 'lampung', nama: 'Bandar Lampung', provinsi: 'Lampung', latitude: -5.39714, longitude: 105.266789, tzOffsetHours: 7, tzLabel: 'WIB', declinationDeg: 0.6 },

  // Jawa (WIB)
  { id: 'dki-jakarta', nama: 'Jakarta (Monas)', provinsi: 'DKI Jakarta', latitude: -6.175392, longitude: 106.827153, tzOffsetHours: 7, tzLabel: 'WIB', declinationDeg: 0.7 },
  { id: 'banten', nama: 'Serang', provinsi: 'Banten', latitude: -6.110366, longitude: 106.163975, tzOffsetHours: 7, tzLabel: 'WIB', declinationDeg: 0.7 },
  { id: 'jabar', nama: 'Bandung', provinsi: 'Jawa Barat', latitude: -6.917464, longitude: 107.619123, tzOffsetHours: 7, tzLabel: 'WIB', declinationDeg: 0.8 },
  { id: 'jateng', nama: 'Semarang', provinsi: 'Jawa Tengah', latitude: -6.966667, longitude: 110.416664, tzOffsetHours: 7, tzLabel: 'WIB', declinationDeg: 1.0 },
  { id: 'diy', nama: 'Yogyakarta', provinsi: 'DI Yogyakarta', latitude: -7.79558, longitude: 110.36949, tzOffsetHours: 7, tzLabel: 'WIB', declinationDeg: 1.0 },
  { id: 'jatim', nama: 'Surabaya', provinsi: 'Jawa Timur', latitude: -7.257472, longitude: 112.752088, tzOffsetHours: 7, tzLabel: 'WIB', declinationDeg: 1.1 },

  // Kalimantan (WIB & WITA)
  { id: 'kalbar', nama: 'Pontianak', provinsi: 'Kalimantan Barat', latitude: -0.02633, longitude: 109.342504, tzOffsetHours: 7, tzLabel: 'WIB', declinationDeg: 0.6 },
  { id: 'kalteng', nama: 'Palangka Raya', provinsi: 'Kalimantan Tengah', latitude: -2.216105, longitude: 113.913977, tzOffsetHours: 7, tzLabel: 'WIB', declinationDeg: 0.9 },
  { id: 'kalsel', nama: 'Banjarmasin', provinsi: 'Kalimantan Selatan', latitude: -3.318607, longitude: 114.594378, tzOffsetHours: 8, tzLabel: 'WITA', declinationDeg: 1.0 },
  { id: 'kaltim', nama: 'Samarinda', provinsi: 'Kalimantan Timur', latitude: -0.502106, longitude: 117.153709, tzOffsetHours: 8, tzLabel: 'WITA', declinationDeg: 0.9 },
  { id: 'kaltara', nama: 'Tanjung Selor', provinsi: 'Kalimantan Utara', latitude: 2.8375, longitude: 117.3653, tzOffsetHours: 8, tzLabel: 'WITA', declinationDeg: 0.7 },

  // Bali & Nusa Tenggara (WITA)
  { id: 'bali', nama: 'Denpasar', provinsi: 'Bali', latitude: -8.670458, longitude: 115.212629, tzOffsetHours: 8, tzLabel: 'WITA', declinationDeg: 1.3 },
  { id: 'ntb', nama: 'Mataram', provinsi: 'Nusa Tenggara Barat', latitude: -8.583333, longitude: 116.116669, tzOffsetHours: 8, tzLabel: 'WITA', declinationDeg: 1.4 },
  { id: 'ntt', nama: 'Kupang', provinsi: 'Nusa Tenggara Timur', latitude: -10.1772, longitude: 123.607033, tzOffsetHours: 8, tzLabel: 'WITA', declinationDeg: 2.1 },

  // Sulawesi (WITA)
  { id: 'sulsel', nama: 'Makassar', provinsi: 'Sulawesi Selatan', latitude: -5.147665, longitude: 119.432731, tzOffsetHours: 8, tzLabel: 'WITA', declinationDeg: 1.3 },
  { id: 'sulbar', nama: 'Mamuju', provinsi: 'Sulawesi Barat', latitude: -2.677, longitude: 118.887, tzOffsetHours: 8, tzLabel: 'WITA', declinationDeg: 1.1 },
  { id: 'sulteng', nama: 'Palu', provinsi: 'Sulawesi Tengah', latitude: -0.8917, longitude: 119.8707, tzOffsetHours: 8, tzLabel: 'WITA', declinationDeg: 1.0 },
  { id: 'sultra', nama: 'Kendari', provinsi: 'Sulawesi Tenggara', latitude: -3.99846, longitude: 122.512974, tzOffsetHours: 8, tzLabel: 'WITA', declinationDeg: 1.4 },
  { id: 'gorontalo', nama: 'Gorontalo', provinsi: 'Gorontalo', latitude: 0.543544, longitude: 123.056769, tzOffsetHours: 8, tzLabel: 'WITA', declinationDeg: 1.0 },
  { id: 'sulut', nama: 'Manado', provinsi: 'Sulawesi Utara', latitude: 1.47483, longitude: 124.842079, tzOffsetHours: 8, tzLabel: 'WITA', declinationDeg: 1.0 },

  // Maluku & Papua (WIT)
  { id: 'malut', nama: 'Ternate', provinsi: 'Maluku Utara', latitude: 0.789275, longitude: 127.363628, tzOffsetHours: 9, tzLabel: 'WIT', declinationDeg: 1.3 },
  { id: 'maluku', nama: 'Ambon', provinsi: 'Maluku', latitude: -3.69543, longitude: 128.181412, tzOffsetHours: 9, tzLabel: 'WIT', declinationDeg: 1.9 },
  { id: 'pabar', nama: 'Manokwari', provinsi: 'Papua Barat', latitude: -0.861453, longitude: 134.062042, tzOffsetHours: 9, tzLabel: 'WIT', declinationDeg: 2.3 },
  { id: 'pabardaya', nama: 'Sorong', provinsi: 'Papua Barat Daya', latitude: -0.876163, longitude: 131.255829, tzOffsetHours: 9, tzLabel: 'WIT', declinationDeg: 2.0 },
  { id: 'papua', nama: 'Jayapura', provinsi: 'Papua', latitude: -2.591603, longitude: 140.668999, tzOffsetHours: 9, tzLabel: 'WIT', declinationDeg: 3.1 },
  { id: 'pateng', nama: 'Nabire', provinsi: 'Papua Tengah', latitude: -3.366667, longitude: 135.483337, tzOffsetHours: 9, tzLabel: 'WIT', declinationDeg: 2.8 },
  { id: 'papeg', nama: 'Wamena', provinsi: 'Papua Pegunungan', latitude: -4.094722, longitude: 138.943893, tzOffsetHours: 9, tzLabel: 'WIT', declinationDeg: 3.3 },
  { id: 'pasel', nama: 'Merauke', provinsi: 'Papua Selatan', latitude: -8.493244, longitude: 140.401849, tzOffsetHours: 9, tzLabel: 'WIT', declinationDeg: 3.8 },

  // Rujukan Tanah Suci (untuk verifikasi 'ainul ka'bah / jarak ~0 km)
  { id: 'makkah', nama: 'Masjidil Haram (Makkah)', provinsi: 'Arab Saudi', latitude: 21.422511, longitude: 39.826203, tzOffsetHours: 3, tzLabel: 'WAS', declinationDeg: 3.9 }
];

export function getCityPresetById(id: string): IndonesiaCityPreset | undefined {
  return INDONESIA_CITY_PRESETS.find((c) => c.id === id);
}
