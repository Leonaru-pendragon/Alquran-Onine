import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Compass,
  Navigation,
  MapPin,
  Sun,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  BookOpen,
  SlidersHorizontal,
  Info,
  Loader2,
  Smartphone
} from 'lucide-react';
import {
  DEFAULT_CITY_ID,
  INDONESIA_CITY_PRESETS,
  MUI_QIBLA_REFERENCE,
  getCityPresetById
} from '../data/indonesiaCities';
import {
  calculateQiblaMUI,
  calculateSolarPosition,
  calculateDailyRashdulQiblat,
  computeCompassAngles,
  formatCoordDMS,
  formatDMS,
  getNextIstiwaAzham,
  normalizeAngle,
  validateCoordinates
} from '../utils/qiblaMath';
import {
  computeHeadingFromQuaternion,
  extractHeadingFromEvent,
  getScreenOrientationAngle,
  isLikelyIOSDevice,
  requiresIOSOrientationPermission,
  smoothAngleStep,
  type OrientationLikeEvent
} from '../utils/compassSensor';

const QIBLA_STORAGE_KEY = 'quran_qibla_location_v1';

type LocationMode = 'preset' | 'gps' | 'manual';

interface StoredQiblaPrefs {
  mode: LocationMode;
  cityId: string;
  latitude: number;
  longitude: number;
  locationLabel: string;
  useMagneticCorrection: boolean;
  customDeclination: number | null;
}

type SensorStatus =
  | 'listening'
  | 'live'
  | 'waiting-ios-permission'
  | 'unsupported'
  | 'manual';

interface GenericAbsoluteOrientationSensor {
  quaternion: [number, number, number, number] | null;
  start: () => void;
  stop: () => void;
  addEventListener: (type: string, listener: () => void) => void;
  removeEventListener: (type: string, listener: () => void) => void;
}

interface DeviceOrientationStaticWithPermission {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

function loadStoredQiblaPrefs(): StoredQiblaPrefs {
  const defaultCity = getCityPresetById(DEFAULT_CITY_ID) ?? INDONESIA_CITY_PRESETS[0];
  const fallback: StoredQiblaPrefs = {
    mode: 'preset',
    cityId: defaultCity.id,
    latitude: defaultCity.latitude,
    longitude: defaultCity.longitude,
    locationLabel: `${defaultCity.nama}, ${defaultCity.provinsi}`,
    useMagneticCorrection: false,
    customDeclination: null
  };

  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(QIBLA_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<StoredQiblaPrefs>;
    if (
      typeof parsed.latitude === 'number' &&
      Number.isFinite(parsed.latitude) &&
      parsed.latitude >= -90 &&
      parsed.latitude <= 90 &&
      typeof parsed.longitude === 'number' &&
      Number.isFinite(parsed.longitude) &&
      parsed.longitude >= -180 &&
      parsed.longitude <= 180
    ) {
      return {
        mode:
          parsed.mode === 'gps' || parsed.mode === 'manual' || parsed.mode === 'preset'
            ? parsed.mode
            : 'preset',
        cityId: typeof parsed.cityId === 'string' ? parsed.cityId : defaultCity.id,
        latitude: parsed.latitude,
        longitude: parsed.longitude,
        locationLabel:
          typeof parsed.locationLabel === 'string' && parsed.locationLabel.trim()
            ? parsed.locationLabel.trim()
            : fallback.locationLabel,
        useMagneticCorrection: Boolean(parsed.useMagneticCorrection),
        customDeclination:
          typeof parsed.customDeclination === 'number' &&
          Number.isFinite(parsed.customDeclination) &&
          parsed.customDeclination >= -25 &&
          parsed.customDeclination <= 25
            ? parsed.customDeclination
            : null
      };
    }
  } catch {
    // ignore storage errors
  }
  return fallback;
}

const COMPASS_TICKS = Array.from({ length: 72 }, (_, i) => {
  const deg = i * 5;
  const isMajor = deg % 30 === 0;
  const isMedium = !isMajor && deg % 15 === 0;
  return { deg, isMajor, isMedium };
});

const CARDINAL_LABELS = [
  { deg: 0, label: 'U', full: 'Utara', isNorth: true },
  { deg: 90, label: 'T', full: 'Timur', isNorth: false },
  { deg: 180, label: 'S', full: 'Selatan', isNorth: false },
  { deg: 270, label: 'B', full: 'Barat', isNorth: false }
];

export const QiblaCompassView: React.FC = () => {
  const initialPrefs = useMemo(() => loadStoredQiblaPrefs(), []);

  const [mode, setMode] = useState<LocationMode>(initialPrefs.mode);
  const [selectedCityId, setSelectedCityId] = useState<string>(initialPrefs.cityId);
  const [citySearch, setCitySearch] = useState('');
  const [latitude, setLatitude] = useState<number>(initialPrefs.latitude);
  const [longitude, setLongitude] = useState<number>(initialPrefs.longitude);
  const [locationLabel, setLocationLabel] = useState<string>(initialPrefs.locationLabel);

  // Manual coordinates form
  const [manualLatInput, setManualLatInput] = useState<string>(initialPrefs.latitude.toFixed(6));
  const [manualLngInput, setManualLngInput] = useState<string>(initialPrefs.longitude.toFixed(6));
  const [manualErrors, setManualErrors] = useState<{ lat?: string; lng?: string }>({});
  const [showManualForm, setShowManualForm] = useState<boolean>(initialPrefs.mode === 'manual');

  // GPS state
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsAccuracyMeters, setGpsAccuracyMeters] = useState<number | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);

  // Heading & auto-sensor state (always attach listeners immediately on mount;
  // only show iOS one-tap unlock prompt on actual iOS/iPadOS devices requiring gesture permission)
  const needsIosPermission = useMemo(
    () => requiresIOSOrientationPermission() && isLikelyIOSDevice(),
    []
  );
  const [rawHeading, setRawHeading] = useState<number>(0);
  const [sensorActive, setSensorActive] = useState<boolean>(true);
  const [sensorStatus, setSensorStatus] = useState<SensorStatus>(() =>
    needsIosPermission ? 'waiting-ios-permission' : 'listening'
  );
  const [sensorSourceLabel, setSensorSourceLabel] = useState<string>(() =>
    needsIosPermission
      ? 'Ketuk kompas untuk aktifkan sensor gerak'
      : 'Mendeteksi sensor gerak otomatis...'
  );
  const [sensorError, setSensorError] = useState<string | null>(null);
  const [hasReceivedSensorData, setHasReceivedSensorData] = useState<boolean>(false);

  // Magnetic declination calibration
  const [useMagneticCorrection, setUseMagneticCorrection] = useState<boolean>(
    initialPrefs.useMagneticCorrection
  );
  const [customDeclination, setCustomDeclination] = useState<number | null>(
    initialPrefs.customDeclination
  );

  // Real-time clock for live solar azimuth & Rashdul Qiblat
  const [now, setNow] = useState<Date>(() => new Date());

  // 60fps direct-DOM refs for lag-free circular compass motion
  const dialSvgRef = useRef<SVGSVGElement | null>(null);
  const roseGroupRef = useRef<SVGGElement | null>(null);
  const needleGroupRef = useRef<SVGGElement | null>(null);
  const targetHeadingRef = useRef<number>(0);
  const roseAngleRef = useRef<number>(0);
  const needleAngleRef = useRef<number>(0);
  const qiblaAzimuthRef = useRef<number>(0);
  const declinationRef = useRef<number>(0);
  const useMagRef = useRef<boolean>(initialPrefs.useMagneticCorrection);
  const lastUiCommitRef = useRef<number>(-1000);
  const prevAlignedRef = useRef<boolean>(false);
  const isDraggingRef = useRef<boolean>(false);

  // Save location & calibration preferences
  useEffect(() => {
    try {
      const payload: StoredQiblaPrefs = {
        mode,
        cityId: selectedCityId,
        latitude,
        longitude,
        locationLabel,
        useMagneticCorrection,
        customDeclination
      };
      window.localStorage.setItem(QIBLA_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore quota / private mode
    }
  }, [mode, selectedCityId, latitude, longitude, locationLabel, useMagneticCorrection, customDeclination]);

  // Update clock every 30s for live solar position
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);

  // Active city preset metadata (for timezone & reference declination)
  const activePreset = mode === 'preset' ? getCityPresetById(selectedCityId) : undefined;

  const qibla = useMemo(
    () =>
      calculateQiblaMUI(
        latitude,
        longitude,
        activePreset
          ? {
              tzOffsetHours: activePreset.tzOffsetHours,
              tzLabel: activePreset.tzLabel,
              declinationDeg: activePreset.declinationDeg
            }
          : undefined
      ),
    [latitude, longitude, activePreset]
  );

  const effectiveDeclination =
    customDeclination !== null ? customDeclination : qibla.estimatedDeclinationDeg;

  const solarNow = useMemo(
    () => calculateSolarPosition(now, latitude, longitude),
    [now, latitude, longitude]
  );

  const dailyRashdul = useMemo(
    () =>
      calculateDailyRashdulQiblat(
        now,
        latitude,
        longitude,
        qibla.azimuthDeg,
        qibla.tzOffsetHours,
        qibla.tzLabel
      ),
    [now, latitude, longitude, qibla.azimuthDeg, qibla.tzOffsetHours, qibla.tzLabel]
  );

  const nextIstiwa = useMemo(() => getNextIstiwaAzham(now), [now]);

  const compass = useMemo(
    () =>
      computeCompassAngles({
        qiblaAzimuthDeg: qibla.azimuthDeg,
        rawHeadingDeg: rawHeading,
        declinationDeg: effectiveDeclination,
        useMagneticCorrection,
        sunAzimuthDeg: solarNow.elevationDeg > 0 ? solarNow.azimuthDeg : undefined
      }),
    [
      qibla.azimuthDeg,
      rawHeading,
      effectiveDeclination,
      useMagneticCorrection,
      solarNow.elevationDeg,
      solarNow.azimuthDeg
    ]
  );

  // Keep latest target Qibla & declination values in refs for zero-lag 60fps animation loop
  qiblaAzimuthRef.current = qibla.azimuthDeg;
  declinationRef.current = effectiveDeclination;
  useMagRef.current = useMagneticCorrection;

  // Smooth 60fps requestAnimationFrame loop that drives SVG rotation directly with shortest-path filtering
  useEffect(() => {
    let rafId = 0;

    const frame = () => {
      const effectiveHeading = normalizeAngle(
        useMagRef.current
          ? targetHeadingRef.current + declinationRef.current
          : targetHeadingRef.current
      );
      const targetRose = normalizeAngle(-effectiveHeading);
      const targetNeedle = normalizeAngle(qiblaAzimuthRef.current - effectiveHeading);

      roseAngleRef.current = smoothAngleStep(roseAngleRef.current, targetRose, 0.24);
      needleAngleRef.current = smoothAngleStep(needleAngleRef.current, targetNeedle, 0.24);

      if (roseGroupRef.current) {
        roseGroupRef.current.style.transform = `rotate(${roseAngleRef.current.toFixed(2)}deg)`;
      }
      if (needleGroupRef.current) {
        needleGroupRef.current.style.transform = `rotate(${needleAngleRef.current.toFixed(2)}deg)`;
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  // Subtle haptic vibration once when crossing into alignment on supported mobile devices
  useEffect(() => {
    if (sensorStatus === 'live' && compass.isAligned && !prevAlignedRef.current) {
      try {
        navigator.vibrate?.(45);
      } catch {
        // ignore unsupported vibration API
      }
    }
    prevAlignedRef.current = compass.isAligned;
  }, [compass.isAligned, sensorStatus]);

  // Silent auto-GPS fetch on mount if the user already granted geolocation permission
  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation || !navigator.permissions?.query) {
      return;
    }
    let cancelled = false;
    navigator.permissions
      .query({ name: 'geolocation' as PermissionName })
      .then((status) => {
        if (cancelled || status.state !== 'granted' || initialPrefs.mode === 'manual') return;
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            if (cancelled) return;
            setMode('gps');
            setLatitude(pos.coords.latitude);
            setLongitude(pos.coords.longitude);
            setGpsAccuracyMeters(Math.round(pos.coords.accuracy));
            setLocationLabel('Lokasi GPS Otomatis');
            setManualLatInput(pos.coords.latitude.toFixed(6));
            setManualLngInput(pos.coords.longitude.toFixed(6));
          },
          () => {
            // keep selected city preset silently
          },
          { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
        );
      })
      .catch(() => {
        // permissions API unavailable in older WebViews
      });
    return () => {
      cancelled = true;
    };
  }, [initialPrefs.mode]);

  // Commit sensor heading smoothly to refs immediately (60Hz) and throttle React text readout (~12Hz)
  const applySensorHeading = (nextDeg: number, sourceLabel: string) => {
    targetHeadingRef.current = nextDeg;
    const ts = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (ts - lastUiCommitRef.current >= 75) {
      lastUiCommitRef.current = ts;
      setRawHeading(nextDeg);
      setHasReceivedSensorData(true);
      setSensorStatus('live');
      setSensorSourceLabel(sourceLabel);
    }
  };

  // Multi-strategy automatic hardware compass subscription
  useEffect(() => {
    if (!sensorActive || typeof window === 'undefined') return;

    let receivedAbsolute = false;
    let genericSensor: GenericAbsoluteOrientationSensor | null = null;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;

    // 1. Try W3C Generic Sensor API (`AbsoluteOrientationSensor`) for Android Chrome / Chromium fused 9-DOF heading
    const SensorCtor = (
      window as unknown as {
        AbsoluteOrientationSensor?: new (opts?: { frequency?: number; referenceFrame?: string }) => GenericAbsoluteOrientationSensor;
      }
    ).AbsoluteOrientationSensor;

    if (typeof SensorCtor === 'function') {
      try {
        genericSensor = new SensorCtor({ frequency: 30, referenceFrame: 'device' });
        const onReading = () => {
          if (!genericSensor?.quaternion) return;
          const [qx, qy, qz, qw] = genericSensor.quaternion;
          const h = computeHeadingFromQuaternion(qx, qy, qz, qw, getScreenOrientationAngle());
          if (h !== null) {
            receivedAbsolute = true;
            applySensorHeading(h, 'Sensor Live Aktif (3D Magnetometer)');
          }
        };
        genericSensor.addEventListener('reading', onReading);
        genericSensor.addEventListener('error', () => {
          // Gracefully continue with DeviceOrientation listeners
          genericSensor = null;
        });
        genericSensor.start();
      } catch {
        genericSensor = null;
      }
    }

    // 2. Android `deviceorientationabsolute` listener (tilt-compensated W3C Euler angles)
    const handleAbsolute = (event: Event) => {
      const sample = extractHeadingFromEvent(
        event as unknown as OrientationLikeEvent,
        getScreenOrientationAngle(),
        true
      );
      if (!sample) return;
      receivedAbsolute = true;
      applySensorHeading(sample.headingDeg, 'Sensor Live Aktif (Magnetometer Absolut)');
    };

    // 3. Universal `deviceorientation` listener (iOS `webkitCompassHeading` + Android/mobile fallback)
    const handleStandard = (event: Event) => {
      const ev = event as unknown as OrientationLikeEvent;
      if (receivedAbsolute && typeof ev.webkitCompassHeading !== 'number') return;

      const sample = extractHeadingFromEvent(ev, getScreenOrientationAngle(), false);
      if (!sample) return;

      if (sample.source === 'webkit') {
        receivedAbsolute = true;
        applySensorHeading(sample.headingDeg, 'Sensor Live Aktif (Kompas iOS)');
      } else if (sample.isAbsolute) {
        receivedAbsolute = true;
        applySensorHeading(sample.headingDeg, 'Sensor Live Aktif (Magnetometer)');
      } else {
        applySensorHeading(sample.headingDeg, 'Sensor Gerak Aktif (Relatif)');
      }
    };

    window.addEventListener('deviceorientationabsolute', handleAbsolute, true);
    window.addEventListener('deviceorientation', handleStandard, true);

    // If no event arrives within 2.5s (typical on desktop PC without a magnetometer),
    // update message clearly while keeping listeners alive if a sensor turns on later.
    fallbackTimer = setTimeout(() => {
      setSensorStatus((prev) => {
        if (prev === 'listening') {
          setSensorSourceLabel('Tidak ada sensor gerak terdeteksi (pakai putar manual)');
          return 'unsupported';
        }
        return prev;
      });
    }, 2500);

    return () => {
      if (fallbackTimer) clearTimeout(fallbackTimer);
      window.removeEventListener('deviceorientationabsolute', handleAbsolute, true);
      window.removeEventListener('deviceorientation', handleStandard, true);
      if (genericSensor) {
        try {
          genericSensor.stop();
        } catch {
          // ignore stop error
        }
      }
    };
  }, [sensorActive]);

  const requestAndEnableSensor = async () => {
    setSensorError(null);

    if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
      setSensorStatus('unsupported');
      setSensorSourceLabel('Perangkat ini tidak memiliki sensor kompas');
      setSensorError(
        'Peramban atau perangkat ini tidak menyediakan sensor gerak kompas. Silakan putar cincin kompas atau geser pengatur sudut manual.'
      );
      return;
    }

    const DOE = window.DeviceOrientationEvent as unknown as DeviceOrientationStaticWithPermission;
    if (typeof DOE.requestPermission === 'function') {
      try {
        const res = await DOE.requestPermission();
        if (res !== 'granted') {
          setSensorStatus('waiting-ios-permission');
          setSensorError(
            'Izin sensor gerak ditolak. Buka Pengaturan Safari/Browser → Motion & Orientation Access lalu coba lagi.'
          );
          return;
        }
      } catch {
        setSensorStatus('waiting-ios-permission');
        setSensorError('Gagal meminta izin sensor gerak pada perangkat iOS ini.');
        return;
      }
    }

    setSensorActive(true);
    setSensorStatus('listening');
    setSensorSourceLabel('Menunggu pembacaan sensor...');
  };

  const handleResumeOrToggleSensor = () => {
    if (sensorActive && sensorStatus === 'live') {
      setSensorActive(false);
      setSensorStatus('manual');
      setSensorSourceLabel('Putar Manual');
      return;
    }
    void requestAndEnableSensor();
  };

  const switchToManualHeading = (nextDeg: number) => {
    targetHeadingRef.current = nextDeg;
    setSensorActive(false);
    setSensorStatus('manual');
    setSensorSourceLabel('Putar Manual');
    setRawHeading(nextDeg);
  };

  const handleSelectCity = (cityId: string) => {
    const city = getCityPresetById(cityId);
    if (!city) return;
    setMode('preset');
    setSelectedCityId(city.id);
    setLatitude(city.latitude);
    setLongitude(city.longitude);
    setLocationLabel(`${city.nama}, ${city.provinsi}`);
    setManualLatInput(city.latitude.toFixed(6));
    setManualLngInput(city.longitude.toFixed(6));
    setManualErrors({});
    setGpsAccuracyMeters(null);
    setGpsError(null);
    setCustomDeclination(null);
  };

  const handleRequestGps = () => {
    setGpsError(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsError('Layanan lokasi GPS tidak tersedia pada peramban ini.');
      return;
    }
    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nextLat = pos.coords.latitude;
        const nextLng = pos.coords.longitude;
        setMode('gps');
        setLatitude(nextLat);
        setLongitude(nextLng);
        setGpsAccuracyMeters(Math.round(pos.coords.accuracy));
        setLocationLabel('Lokasi GPS Perangkat');
        setManualLatInput(nextLat.toFixed(6));
        setManualLngInput(nextLng.toFixed(6));
        setManualErrors({});
        setCustomDeclination(null);
        setGpsLoading(false);
      },
      (err) => {
        setGpsLoading(false);
        if (err.code === err.PERMISSION_DENIED) {
          setGpsError(
            'Izin lokasi ditolak. Pilih kota Indonesia di daftar bawah atau masukkan koordinat lintang dan bujur secara manual.'
          );
        } else if (err.code === err.TIMEOUT) {
          setGpsError('Waktu pencarian sinyal GPS habis. Coba lagi di ruang terbuka atau pilih kota secara manual.');
        } else {
          setGpsError('Sinyal GPS belum tersedia. Anda dapat memilih kota resmi atau mengisi koordinat manual.');
        }
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
    );
  };

  const handleApplyManualCoords = (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateCoordinates(manualLatInput, manualLngInput);
    if (!check.valid || check.latitude === undefined || check.longitude === undefined) {
      setManualErrors({ lat: check.latError, lng: check.lngError });
      return;
    }
    setManualErrors({});
    setMode('manual');
    setLatitude(check.latitude);
    setLongitude(check.longitude);
    setLocationLabel('Koordinat Kustom');
    setGpsAccuracyMeters(null);
    setGpsError(null);
    setCustomDeclination(null);
  };

  // Interactive pointer drag on SVG compass dial
  const updateHeadingFromPointer = (clientX: number, clientY: number) => {
    if (!dialSvgRef.current) return;
    const rect = dialSvgRef.current.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const angleFromTop = Math.atan2(clientX - cx, -(clientY - cy)) * (180 / Math.PI);
    switchToManualHeading(normalizeAngle(Math.round(angleFromTop)));
  };

  const handleDialPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    // On iOS 13+, first tap on the compass unlocks real hardware motion automatically!
    if (sensorStatus === 'waiting-ios-permission') {
      void requestAndEnableSensor();
      return;
    }
    isDraggingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateHeadingFromPointer(e.clientX, e.clientY);
  };

  const handleDialPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!isDraggingRef.current) return;
    updateHeadingFromPointer(e.clientX, e.clientY);
  };

  const handleDialPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (isDraggingRef.current) {
      isDraggingRef.current = false;
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const filteredCities = useMemo(() => {
    const q = citySearch.trim().toLowerCase();
    if (!q) return INDONESIA_CITY_PRESETS;
    return INDONESIA_CITY_PRESETS.filter(
      (c) =>
        c.nama.toLowerCase().includes(q) ||
        c.provinsi.toLowerCase().includes(q) ||
        c.tzLabel.toLowerCase().includes(q)
    );
  }, [citySearch]);

  const alignmentStatusText = qibla.isNearKaabah
    ? 'Anda berada di kawasan Masjidil Haram (’Ainul Ka’bah)'
    : compass.isAligned
      ? 'Tepat menghadap arah kiblat'
      : compass.alignmentErrorDeg > 0
        ? `Putar ${Math.abs(compass.alignmentErrorDeg).toFixed(1)}° ke kanan`
        : `Putar ${Math.abs(compass.alignmentErrorDeg).toFixed(1)}° ke kiri`;

  const currentSunTimeLabel = `${String(
    new Date(now.getTime() + qibla.tzOffsetHours * 3600000).getUTCHours()
  ).padStart(2, '0')}:${String(
    new Date(now.getTime() + qibla.tzOffsetHours * 3600000).getUTCMinutes()
  ).padStart(2, '0')} ${qibla.tzLabel}`;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-6 space-y-5">
      {/* Page Header */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 [body.theme-sepia_&]:text-[#624f3a]">
          <span className="font-semibold text-emerald-700 dark:text-emerald-400 [body.theme-sepia_&]:text-amber-900">
            {MUI_QIBLA_REFERENCE.fatwaNomor}
          </span>
          <span aria-hidden="true">·</span>
          <span>Standar Hisab Kemenag RI (SIHAT)</span>
          <span aria-hidden="true">·</span>
          <span>Datum WGS84</span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 [body.theme-sepia_&]:text-[#2c2217]">
          Kompas Arah Kiblat
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 [body.theme-sepia_&]:text-[#624f3a] max-w-3xl">
          Perhitungan trigonometri bola lingkaran besar mengacu pada koordinat resmi Ka’bah{' '}
          <span className="font-mono tabular-nums whitespace-nowrap text-slate-800 dark:text-slate-200 [body.theme-sepia_&]:text-[#2c2217]">
            {MUI_QIBLA_REFERENCE.kaabah.latitudeDms}
          </span>
          {', '}
          <span className="font-mono tabular-nums whitespace-nowrap text-slate-800 dark:text-slate-200 [body.theme-sepia_&]:text-[#2c2217]">
            {MUI_QIBLA_REFERENCE.kaabah.longitudeDms}
          </span>
          .
        </p>
      </div>

      {/* Main Asymmetric Split Instrument Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT / PRIMARY FOCAL ANCHOR: High-Precision SVG Compass Instrument */}
        <section
          aria-label="Instrumen Kompas Arah Kiblat"
          className="lg:col-span-7 rounded-2xl p-4 sm:p-6 bg-white dark:bg-slate-900/70 [body.theme-sepia_&]:bg-[#f5ece0] border border-slate-200/80 dark:border-slate-800 [body.theme-sepia_&]:border-[#dec9a5] flex flex-col items-center gap-4"
        >
          {/* Alignment Status Readout (Text + Icon, never hue-only) */}
          <div
            data-testid="qibla-alignment-banner"
            className={`w-full max-w-md flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border text-sm font-semibold transition-colors ${
              compass.isAligned || qibla.isNearKaabah
                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300 [body.theme-sepia_&]:bg-emerald-900/10 [body.theme-sepia_&]:border-emerald-700/40 [body.theme-sepia_&]:text-emerald-900'
                : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 [body.theme-sepia_&]:bg-[#ece1ce] [body.theme-sepia_&]:border-[#d8c39f] [body.theme-sepia_&]:text-[#382c1e]'
            }`}
          >
            {compass.isAligned || qibla.isNearKaabah ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <Compass className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            )}
            <span className="tabular-nums">{alignmentStatusText}</span>
          </div>

          {/* Crisp SVG Compass Rose & Ka'bah Needle */}
          <div className="relative w-full max-w-[300px] sm:max-w-[336px] aspect-square select-none">
            <svg
              ref={dialSvgRef}
              viewBox="0 0 360 360"
              role="img"
              aria-label={`Kompas arah kiblat menunjukkan azimut ${qibla.azimuthDeg.toFixed(2)} derajat dari Utara Sejati menuju ${qibla.arahMataAngin}`}
              onPointerDown={handleDialPointerDown}
              onPointerMove={handleDialPointerMove}
              onPointerUp={handleDialPointerUp}
              onPointerCancel={handleDialPointerUp}
              className="w-full h-full cursor-grab active:cursor-grabbing touch-none"
            >
              {/* Fixed Outer Lubber Pointer (Top of Phone / Device Heading) */}
              <polygon
                points="180,4 172,18 188,18"
                className={
                  compass.isAligned
                    ? 'fill-emerald-600 dark:fill-emerald-400'
                    : 'fill-slate-800 dark:fill-slate-200'
                }
              />

              {/* Outer Instrument Bezel */}
              <circle
                cx="180"
                cy="180"
                r="156"
                className="fill-slate-50/70 dark:fill-slate-950/60 [body.theme-sepia_&]:fill-[#fbf5e8] stroke-slate-300 dark:stroke-slate-700 [body.theme-sepia_&]:stroke-[#ccb38b]"
                strokeWidth="1.5"
              />

              {/* Inner Precision Guide Rings */}
              <circle
                cx="180"
                cy="180"
                r="116"
                fill="none"
                className="stroke-slate-200 dark:stroke-slate-800 [body.theme-sepia_&]:stroke-[#dfd0b6]"
                strokeWidth="1"
              />
              <circle
                cx="180"
                cy="180"
                r="62"
                fill="none"
                className="stroke-slate-200/80 dark:stroke-slate-800/80 [body.theme-sepia_&]:stroke-[#e5d8c0]"
                strokeWidth="1"
                strokeDasharray="3 4"
              />

              {/* Subtle Crosshair Axis */}
              <line x1="180" y1="120" x2="180" y2="240" className="stroke-slate-200/80 dark:stroke-slate-800/80" strokeWidth="1" />
              <line x1="120" y1="180" x2="240" y2="180" className="stroke-slate-200/80 dark:stroke-slate-800/80" strokeWidth="1" />

              {/* Rotating Compass Rose (Counter-rotates smoothly via 60fps rAF ref so U = True North) */}
              <g
                ref={roseGroupRef}
                style={{
                  transformOrigin: '180px 180px',
                  willChange: 'transform'
                }}
              >
                {/* 72 Degree Ticks */}
                {COMPASS_TICKS.map(({ deg, isMajor, isMedium }) => {
                  const rOuter = 152;
                  const rInner = isMajor ? 138 : isMedium ? 143 : 147;
                  return (
                    <line
                      key={deg}
                      x1="180"
                      y1={180 - rOuter}
                      x2="180"
                      y2={180 - rInner}
                      transform={`rotate(${deg} 180 180)`}
                      strokeWidth={isMajor ? 2 : isMedium ? 1.3 : 0.9}
                      className={
                        deg === 0
                          ? 'stroke-rose-600 dark:stroke-rose-400'
                          : isMajor
                            ? 'stroke-slate-600 dark:stroke-slate-300'
                            : 'stroke-slate-300 dark:stroke-slate-700'
                      }
                    />
                  );
                })}

                {/* Degree Numbers every 30° except cardinals */}
                {[30, 60, 120, 150, 210, 240, 300, 330].map((deg) => (
                  <text
                    key={`num-${deg}`}
                    x="180"
                    y="56"
                    textAnchor="middle"
                    dominantBaseline="middle"
                    transform={`rotate(${deg} 180 180)`}
                    className="fill-slate-500 dark:fill-slate-400 [body.theme-sepia_&]:fill-[#6e5840] text-[10px] font-mono font-medium"
                  >
                    {deg}
                  </text>
                ))}

                {/* Cardinal Points (U / T / S / B) */}
                {CARDINAL_LABELS.map(({ deg, label, isNorth }) => (
                  <text
                    key={label}
                    x="180"
                    y="57"
                    textAnchor="middle"
                    dominantBaseline="middle"
                    transform={`rotate(${deg} 180 180)`}
                    className={
                      isNorth
                        ? 'fill-rose-600 dark:fill-rose-400 text-[15px] font-bold'
                        : 'fill-slate-800 dark:fill-slate-100 [body.theme-sepia_&]:fill-[#2c2217] text-[14px] font-bold'
                    }
                  >
                    {label}
                  </text>
                ))}

                {/* Live Sun Azimuth Marker on Outer Ring (if Sun is currently above horizon) */}
                {solarNow.elevationDeg > 0 && (
                  <g transform={`rotate(${solarNow.azimuthDeg} 180 180)`}>
                    <line
                      x1="180"
                      y1="28"
                      x2="180"
                      y2="46"
                      className="stroke-amber-500"
                      strokeWidth="1.5"
                      strokeDasharray="2 2"
                    />
                    <circle
                      cx="180"
                      cy="26"
                      r="7"
                      className="fill-amber-400 stroke-amber-600 dark:stroke-amber-200"
                      strokeWidth="1.5"
                    />
                  </g>
                )}
              </g>

              {/* Qibla Direction Vector & Ka'bah Emblem (60fps rAF ref) */}
              <g
                ref={needleGroupRef}
                data-testid="qibla-needle"
                style={{
                  transformOrigin: '180px 180px',
                  willChange: 'transform'
                }}
              >
                {/* Opposite Back-Azimuth Tail */}
                <line
                  x1="180"
                  y1="180"
                  x2="180"
                  y2="292"
                  className="stroke-slate-300 dark:stroke-slate-700 [body.theme-sepia_&]:stroke-[#c7b089]"
                  strokeWidth="2"
                  strokeDasharray="5 5"
                />

                {/* Primary Qibla Bearing Shaft (stops cleanly before degree ring at y=74) */}
                <line
                  x1="180"
                  y1="180"
                  x2="180"
                  y2="78"
                  className={
                    compass.isAligned
                      ? 'stroke-emerald-500 dark:stroke-emerald-400'
                      : 'stroke-emerald-600 dark:stroke-emerald-500'
                  }
                  strokeWidth="3.5"
                  strokeLinecap="round"
                />

                {/* Outer Rim Pointer (clears degree numbers completely) */}
                <polygon
                  points="180,20 172,34 188,34"
                  className="fill-emerald-600 dark:fill-emerald-400"
                />

                {/* Geometric Ka'bah Emblem Mounted Inside Degree Ring */}
                <g transform="translate(166, 76)">
                  <rect
                    x="0"
                    y="0"
                    width="28"
                    height="28"
                    rx="4"
                    className="fill-slate-900 dark:fill-slate-950 stroke-emerald-500 dark:stroke-emerald-400"
                    strokeWidth="2"
                  />
                  {/* Kiswah gold band */}
                  <rect x="2" y="7" width="24" height="4" className="fill-amber-400" />
                  {/* Small doorway detail */}
                  <rect x="11" y="16" width="6" height="10" rx="1" className="fill-amber-300/90" />
                </g>

                {/* Center Pivot */}
                <circle
                  cx="180"
                  cy="180"
                  r="11"
                  className="fill-white dark:fill-slate-900 stroke-emerald-600 dark:stroke-emerald-400"
                  strokeWidth="3"
                />
                <circle cx="180" cy="180" r="3.5" className="fill-emerald-600 dark:fill-emerald-400" />
              </g>
            </svg>
          </div>

          {/* Primary Numeric Readout Strip */}
          <div className="w-full grid grid-cols-3 gap-2 sm:gap-3 pt-3 border-t border-slate-200/80 dark:border-slate-800 [body.theme-sepia_&]:border-[#dec9a5] text-center">
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 [body.theme-sepia_&]:text-[#6e5840]">
                Azimut Kiblat
              </p>
              <p
                data-testid="qibla-azimuth-dms"
                className="text-[12.5px] sm:text-lg font-mono font-bold tabular-nums tracking-tight sm:tracking-normal whitespace-nowrap text-emerald-700 dark:text-emerald-400 [body.theme-sepia_&]:text-emerald-900 mt-0.5"
              >
                {qibla.azimuthDms}
              </p>
              <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {qibla.azimuthDeg.toFixed(2)}° UTSB
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 [body.theme-sepia_&]:text-[#6e5840]">
                Sudut Kemenag
              </p>
              <p
                data-testid="qibla-kemenag-offset"
                className="text-[12.5px] sm:text-lg font-mono font-bold tabular-nums tracking-tight sm:tracking-normal whitespace-nowrap text-slate-900 dark:text-slate-100 [body.theme-sepia_&]:text-[#2c2217] mt-0.5"
              >
                {qibla.kemenagCardinalOffsetLabel}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {qibla.arahMataAngin}
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 [body.theme-sepia_&]:text-[#6e5840]">
                Jarak ke Ka’bah
              </p>
              <p
                data-testid="qibla-distance"
                className="text-[12.5px] sm:text-lg font-mono font-bold tabular-nums whitespace-nowrap text-slate-900 dark:text-slate-100 [body.theme-sepia_&]:text-[#2c2217] mt-0.5"
              >
                {qibla.distanceKm.toLocaleString('id-ID', {
                  minimumFractionDigits: qibla.distanceKm < 10 ? 2 : 0,
                  maximumFractionDigits: qibla.distanceKm < 10 ? 2 : 0
                })}{' '}
                <span className="text-[11px] sm:text-xs font-normal text-slate-500">km</span>
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                WGS84 Geodesik
              </p>
            </div>
          </div>

          {/* Interactive Compass Controls: Auto-Sensor Control + Manual Calibration Slider */}
          <div className="w-full space-y-3 pt-2 border-t border-slate-200/80 dark:border-slate-800 [body.theme-sepia_&]:border-[#dec9a5]">
            {sensorStatus === 'waiting-ios-permission' ? (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => void requestAndEnableSensor()}
                  data-testid="qibla-sensor-toggle"
                  className="w-full min-h-11 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white transition-colors cursor-pointer"
                >
                  <Smartphone className="w-4 h-4 shrink-0" />
                  <span>Ketuk untuk Aktifkan Sensor Gerak (iPhone / iPad)</span>
                </button>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      switchToManualHeading(
                        useMagneticCorrection
                          ? normalizeAngle(Math.round(qibla.azimuthDeg - effectiveDeclination))
                          : normalizeAngle(Math.round(qibla.azimuthDeg))
                      )
                    }
                    className="min-h-10 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    <span>Arahkan ke Kiblat</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => switchToManualHeading(0)}
                    aria-label="Reset kompas ke Utara 0 derajat"
                    title="Reset ke Utara (0°)"
                    className="min-h-10 min-w-10 inline-flex items-center justify-center p-2 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={handleResumeOrToggleSensor}
                  data-testid="qibla-sensor-toggle"
                  className={`min-h-11 inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl transition-colors cursor-pointer ${
                    sensorStatus === 'live'
                      ? 'bg-emerald-700 hover:bg-emerald-800 text-white'
                      : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  }`}
                >
                  <Smartphone className="w-4 h-4 shrink-0" />
                  <span>
                    {sensorStatus === 'live'
                      ? 'Sensor Live Aktif (Jeda)'
                      : sensorStatus === 'manual' || hasReceivedSensorData
                        ? 'Ikuti Sensor Live'
                        : sensorStatus === 'listening'
                          ? 'Sensor Otomatis Aktif'
                          : 'Coba Aktifkan Sensor'}
                  </span>
                </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    switchToManualHeading(
                      useMagneticCorrection
                        ? normalizeAngle(Math.round(qibla.azimuthDeg - effectiveDeclination))
                        : normalizeAngle(Math.round(qibla.azimuthDeg))
                    )
                  }
                  className="min-h-10 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Navigation className="w-3.5 h-3.5" />
                  <span>Arahkan ke Kiblat</span>
                </button>
                <button
                  type="button"
                  onClick={() => switchToManualHeading(0)}
                  aria-label="Reset kompas ke Utara 0 derajat"
                  title="Reset ke Utara (0°)"
                  className="min-h-10 min-w-10 inline-flex items-center justify-center p-2 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            )}

            {/* Manual Heading Slider (also reflects live reading in real time) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs gap-2">
                <label
                  htmlFor="qibla-heading-slider"
                  className="text-slate-600 dark:text-slate-400 [body.theme-sepia_&]:text-[#624f3a] font-medium truncate"
                >
                  Arah hadap perangkat ·{' '}
                  <span data-testid="qibla-sensor-source" className="text-slate-500">
                    {sensorSourceLabel}
                  </span>
                </label>
                <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 shrink-0">
                  {compass.effectiveHeadingDeg.toFixed(1)}°
                </span>
              </div>
              <input
                id="qibla-heading-slider"
                type="range"
                min={0}
                max={359}
                step={1}
                value={Math.round(normalizeAngle(rawHeading)) % 360}
                onChange={(e) => switchToManualHeading(Number(e.target.value))}
                aria-label="Atur arah hadap kompas secara manual"
                className="w-full accent-emerald-600 cursor-pointer"
              />
            </div>

            {sensorError && (
              <div
                role="alert"
                className="flex items-start gap-2 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-200"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{sensorError}</span>
              </div>
            )}
          </div>
        </section>

        {/* RIGHT COLUMN: Location Selector, Calibration & Telemetry */}
        <aside className="lg:col-span-5 space-y-5">
          {/* Location Panel */}
          <div className="rounded-2xl p-5 sm:p-6 bg-white dark:bg-slate-900/70 [body.theme-sepia_&]:bg-[#f5ece0] border border-slate-200/80 dark:border-slate-800 [body.theme-sepia_&]:border-[#dec9a5] space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 [body.theme-sepia_&]:text-[#2c2217] flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span>Titik Lokasi Pengukuran</span>
                </h2>
                <p
                  data-testid="qibla-location-label"
                  className="text-xs text-slate-600 dark:text-slate-400 [body.theme-sepia_&]:text-[#624f3a] mt-1"
                >
                  {locationLabel}
                  {gpsAccuracyMeters !== null ? ` · Akurasi GPS ±${gpsAccuracyMeters} m` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={handleRequestGps}
                disabled={gpsLoading}
                className="min-h-10 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 rounded-lg transition-colors cursor-pointer shrink-0 whitespace-nowrap"
              >
                {gpsLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Navigation className="w-3.5 h-3.5" />
                )}
                <span>{gpsLoading ? 'Mencari...' : 'Pakai GPS'}</span>
              </button>
            </div>

            {gpsError && (
              <div
                role="alert"
                className="flex items-start gap-2 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-200"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{gpsError}</span>
              </div>
            )}

            {/* City Search & 38 Provinces Dropdown */}
            <div className="space-y-2.5">
              <label
                htmlFor="qibla-city-search"
                className="block text-xs font-medium text-slate-600 dark:text-slate-400 [body.theme-sepia_&]:text-[#624f3a]"
              >
                Pilih Kota / Ibu Kota Provinsi (38 Provinsi + Makkah)
              </label>
              <input
                id="qibla-city-search"
                type="search"
                value={citySearch}
                onChange={(e) => setCitySearch(e.target.value)}
                placeholder="Saring kota atau provinsi (mis. Surabaya, Aceh, Makassar)..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60 [body.theme-sepia_&]:bg-[#fbf5e8] [body.theme-sepia_&]:border-[#d8c39f] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
              />
              <select
                aria-label="Pilih kota Indonesia untuk arah kiblat"
                value={mode === 'preset' ? selectedCityId : ''}
                onChange={(e) => handleSelectCity(e.target.value)}
                className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 [body.theme-sepia_&]:bg-[#fbf5e8] [body.theme-sepia_&]:border-[#d8c39f] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 cursor-pointer"
              >
                {mode !== 'preset' && (
                  <option value="" disabled>
                    — {locationLabel} ({latitude.toFixed(4)}, {longitude.toFixed(4)}) —
                  </option>
                )}
                {filteredCities.map((city) => (
                  <option key={city.id} value={city.id}>
                    {city.nama} — {city.provinsi} ({city.tzLabel})
                  </option>
                ))}
              </select>
            </div>

            {/* Coordinates Readout */}
            <div className="grid grid-cols-2 gap-3 pt-3 border-t border-slate-200/80 dark:border-slate-800 [body.theme-sepia_&]:border-[#dec9a5] text-xs">
              <div>
                <span className="text-slate-500 dark:text-slate-400">Lintang</span>
                <p className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                  {formatCoordDMS(latitude, 'lat')}
                </p>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">Bujur</span>
                <p className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                  {formatCoordDMS(longitude, 'lng')}
                </p>
              </div>
            </div>

            {/* Toggle Manual Coordinate Input */}
            <div className="pt-1">
              <button
                type="button"
                aria-expanded={showManualForm}
                onClick={() => setShowManualForm((v) => !v)}
                className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1.5 cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>
                  {showManualForm
                    ? 'Sembunyikan input koordinat manual'
                    : 'Masukkan koordinat lintang & bujur manual'}
                </span>
              </button>

              {showManualForm && (
                <form onSubmit={handleApplyManualCoords} className="mt-3 space-y-3" noValidate>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="manual-lat"
                        className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                      >
                        Lintang Desimal (°)
                      </label>
                      <input
                        id="manual-lat"
                        type="text"
                        inputMode="decimal"
                        value={manualLatInput}
                        onChange={(e) => setManualLatInput(e.target.value)}
                        placeholder="-6.175392"
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60 [body.theme-sepia_&]:bg-[#fbf5e8] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                      />
                      {manualErrors.lat && (
                        <p className="text-[11px] text-rose-600 dark:text-rose-400 mt-1">
                          {manualErrors.lat}
                        </p>
                      )}
                    </div>
                    <div>
                      <label
                        htmlFor="manual-lng"
                        className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                      >
                        Bujur Desimal (°)
                      </label>
                      <input
                        id="manual-lng"
                        type="text"
                        inputMode="decimal"
                        value={manualLngInput}
                        onChange={(e) => setManualLngInput(e.target.value)}
                        placeholder="106.827153"
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60 [body.theme-sepia_&]:bg-[#fbf5e8] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                      />
                      {manualErrors.lng && (
                        <p className="text-[11px] text-rose-600 dark:text-rose-400 mt-1">
                          {manualErrors.lng}
                        </p>
                      )}
                    </div>
                  </div>
                  <button
                    type="submit"
                    className="w-full min-h-10 py-2 px-4 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors cursor-pointer"
                  >
                    Hitung Arah Kiblat Koordinat Ini
                  </button>
                </form>
              )}
            </div>
          </div>

          {/* Geodetic Cross-Check & Magnetic Declination Panel */}
          <div className="rounded-2xl p-5 sm:p-6 bg-white dark:bg-slate-900/70 [body.theme-sepia_&]:bg-[#f5ece0] border border-slate-200/80 dark:border-slate-800 [body.theme-sepia_&]:border-[#dec9a5] space-y-4">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 [body.theme-sepia_&]:text-[#2c2217]">
              Verifikasi Hisab & Deklinasi Magnetik
            </h2>

            <dl className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800 [body.theme-sepia_&]:border-[#e5d8c0]">
                <dt className="text-slate-600 dark:text-slate-400">Trigonometri Bola (MUI / Kemenag)</dt>
                <dd className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                  {formatDMS(qibla.azimuthDeg)} ({qibla.azimuthDeg.toFixed(2)}°)
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800 [body.theme-sepia_&]:border-[#e5d8c0]">
                <dt className="text-slate-600 dark:text-slate-400">Elipsoid WGS84 (Vincenty)</dt>
                <dd className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                  {formatDMS(qibla.vincentyAzimuthDeg)} (Δ {qibla.modelDeltaArcMin.toFixed(1)}′)
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800 [body.theme-sepia_&]:border-[#e5d8c0]">
                <dt className="text-slate-600 dark:text-slate-400">Azimut Kebalikan (Arah Bayangan)</dt>
                <dd className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                  {formatDMS(qibla.backAzimuthDeg)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-600 dark:text-slate-400">Estimasi Deklinasi Magnetik</dt>
                <dd className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                  {effectiveDeclination >= 0
                    ? `+${effectiveDeclination.toFixed(1)}° T`
                    : `${effectiveDeclination.toFixed(1)}° B`}
                </dd>
              </div>
            </dl>

            <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800 [body.theme-sepia_&]:border-[#dec9a5] space-y-2.5">
              <label className="flex items-start gap-2.5 cursor-pointer text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={useMagneticCorrection}
                  onChange={(e) => setUseMagneticCorrection(e.target.checked)}
                  className="mt-0.5 accent-emerald-600 rounded cursor-pointer"
                />
                <span>
                  Terapkan koreksi deklinasi magnetik (aktifkan hanya jika kompas fisik/perangkat Anda membaca <strong>Utara Magnetik</strong> murni).
                </span>
              </label>
              {useMagneticCorrection && (
                <div className="pl-6 space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span>Nilai koreksi deklinasi</span>
                    <span className="font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200">
                      {effectiveDeclination >= 0 ? '+' : ''}
                      {effectiveDeclination.toFixed(1)}°
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-10}
                    max={10}
                    step={0.1}
                    value={effectiveDeclination}
                    onChange={(e) => setCustomDeclination(Number(e.target.value))}
                    aria-label="Sesuaikan deklinasi magnetik"
                    className="w-full accent-emerald-600 cursor-pointer"
                  />
                </div>
              )}
            </div>
          </div>
        </aside>
      </div>

      {/* Bottom 2-Column Balanced Reference Strip: Rashdul Qiblat & Fatwa MUI */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        {/* Card 1: Rashdul Qiblat (Solar Shadow Verification) */}
        <section className="rounded-2xl p-6 bg-white dark:bg-slate-900/70 [body.theme-sepia_&]:bg-[#f5ece0] border border-slate-200/80 dark:border-slate-800 [body.theme-sepia_&]:border-[#dec9a5] flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 [body.theme-sepia_&]:text-[#2c2217] flex items-center gap-2">
                <Sun className="w-4 h-4 text-amber-500" />
                <span>Verifikasi Bayangan Matahari (Rashdul Qiblat)</span>
              </h2>
              <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {currentSunTimeLabel}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 [body.theme-sepia_&]:bg-[#ede1ce]">
                <p className="text-slate-500 dark:text-slate-400">Posisi Matahari Saat Ini</p>
                <p className="font-mono tabular-nums text-sm font-bold text-slate-900 dark:text-slate-100 mt-1">
                  {solarNow.elevationDeg > 0
                    ? `${solarNow.azimuthDeg.toFixed(1)}°`
                    : 'Di bawah ufuk'}
                </p>
                <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                  Tinggi: {solarNow.elevationDeg.toFixed(1)}°
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 [body.theme-sepia_&]:bg-[#ede1ce]">
                <p className="text-slate-500 dark:text-slate-400">Rashdul Qiblat Harian</p>
                <p
                  data-testid="daily-rashdul-time"
                  className="font-mono tabular-nums text-sm font-bold text-emerald-700 dark:text-emerald-400 mt-1"
                >
                  {dailyRashdul.bayangan.found
                    ? dailyRashdul.bayangan.timeFormatted
                    : dailyRashdul.searah.found
                      ? dailyRashdul.searah.timeFormatted
                      : 'Tidak terjadi hari ini'}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {dailyRashdul.bayangan.found
                    ? 'Bayangan mengarah ke Ka’bah'
                    : dailyRashdul.searah.found
                      ? 'Menghadap matahari = kiblat'
                      : 'Gunakan jadwal Istiwa A’zham'}
                </p>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 [body.theme-sepia_&]:bg-amber-900/10 border border-amber-200/70 dark:border-amber-800/40 space-y-1.5 text-xs">
              <p className="font-semibold text-amber-900 dark:text-amber-300">
                Istiwa A’zham Berikutnya (Resmi Kemenag RI): {nextIstiwa.dateLabel}
              </p>
              <p className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                {nextIstiwa.wibTime} · {nextIstiwa.witaTime} · {nextIstiwa.witTime} ({nextIstiwa.daysRemaining} hari lagi)
              </p>
              <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                {nextIstiwa.note}
              </p>
            </div>
          </div>

          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            Tips akurasi: letakkan benda tegak lurus di permukaan rata, cocokkan waktu jam dengan standar BMKG/RRI, lalu tarik garis bayangan. Metode matahari bebas gangguan medan magnet logam atau listrik.
          </p>
        </section>

        {/* Card 2: Official MUI Fatwa Reference & Calibration Guidance */}
        <section className="rounded-2xl p-6 bg-white dark:bg-slate-900/70 [body.theme-sepia_&]:bg-[#f5ece0] border border-slate-200/80 dark:border-slate-800 [body.theme-sepia_&]:border-[#dec9a5] flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 [body.theme-sepia_&]:text-[#2c2217] flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>Rujukan Resmi {MUI_QIBLA_REFERENCE.fatwaNomor}</span>
            </h2>

            <p className="text-xs text-slate-700 dark:text-slate-300 [body.theme-sepia_&]:text-[#4a3b2a] leading-relaxed">
              {MUI_QIBLA_REFERENCE.fatwaRingkasan}
            </p>

            <dl className="space-y-2 text-xs pt-3 border-t border-slate-200/80 dark:border-slate-800 [body.theme-sepia_&]:border-[#dec9a5]">
              <div className="flex flex-col sm:flex-row sm:justify-between gap-0.5">
                <dt className="text-slate-500 dark:text-slate-400">Tanggal Penetapan</dt>
                <dd className="font-medium text-slate-800 dark:text-slate-200">
                  {MUI_QIBLA_REFERENCE.fatwaTanggal} (revisi {MUI_QIBLA_REFERENCE.revisiDari})
                </dd>
              </div>
              <div className="flex flex-col sm:flex-row sm:justify-between gap-0.5">
                <dt className="text-slate-500 dark:text-slate-400">Koordinat Ka’bah (WGS84)</dt>
                <dd className="font-mono tabular-nums font-medium text-slate-800 dark:text-slate-200">
                  {MUI_QIBLA_REFERENCE.kaabah.latitudeDms} · {MUI_QIBLA_REFERENCE.kaabah.longitudeDms}
                </dd>
              </div>
              <div className="flex flex-col sm:flex-row sm:justify-between gap-0.5">
                <dt className="text-slate-500 dark:text-slate-400">Metode Perhitungan</dt>
                <dd className="font-medium text-slate-800 dark:text-slate-200 text-left sm:text-right">
                  {MUI_QIBLA_REFERENCE.metode}
                </dd>
              </div>
            </dl>
          </div>

          <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 [body.theme-sepia_&]:bg-[#ede1ce] text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
            <Info className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
            <span>
              <strong>Kalibrasi sebelum mengukur:</strong> jauhkan ponsel dari casing magnetik, laptop, besi, dan speaker. Gerakkan perangkat membentuk pola <strong>angka 8</strong> beberapa kali agar sensor magnetometer optimal. Untuk penentuan saf permanen masjid, tetap disarankan verifikasi lapangan bersama KUA/SIHAT Kemenag RI menggunakan teodolit.
            </span>
          </div>
        </section>
      </div>
    </div>
  );
};
