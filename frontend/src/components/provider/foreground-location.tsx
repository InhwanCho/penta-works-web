"use client";

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";

type Location = Pick<GeolocationCoordinates, "latitude" | "longitude">;
const ForegroundLocation = createContext<{
  consent: boolean | null;
  decline: () => void;
  location: Location | null;
  pending: boolean;
  message: string;
  refresh: () => void;
}>({ consent: null, decline: () => {}, location: null, pending: false, message: "", refresh: () => {} });

export function useForegroundLocation() {
  return useContext(ForegroundLocation);
}

export default function ForegroundLocationProvider({ children }: { children: ReactNode }) {
  const [consent, setConsent] = useState<boolean | null>(null);
  const [location, setLocation] = useState<Location | null>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const busy = useRef(false);
  const refresh = useCallback(() => {
    if (busy.current) return;
    setConsent(true);
    if (!navigator.geolocation) {
      setMessage("이 브라우저에서는 위치를 조회할 수 없어요.");
      return;
    }
    busy.current = true;
    setPending(true);
    setMessage("");
    function finish(text: string) {
      busy.current = false;
      setPending(false);
      setMessage(text);
    }
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      setLocation({ latitude: coords.latitude, longitude: coords.longitude });
      finish(new Date().toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" }) + " 위치 기준");
    }, error => {
      setLocation(null);
      finish(error.code === 1 ? "위치 권한을 확인해 주세요." : "위치를 찾지 못했어요. 다시 시도해 주세요.");
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
  }, []);

  return (
    <ForegroundLocation.Provider value={{ consent, decline: () => setConsent(false), location, pending, message, refresh }}>
      {children}
    </ForegroundLocation.Provider>
  );
}
