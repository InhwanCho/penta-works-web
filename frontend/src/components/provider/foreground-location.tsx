"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

type Location = Pick<GeolocationCoordinates, "latitude" | "longitude">;
const ForegroundLocation = createContext<Location | null>(null);

export function useForegroundLocation() {
  return useContext(ForegroundLocation);
}

export default function ForegroundLocationProvider({ children }: { children: ReactNode }) {
  const [location, setLocation] = useState<Location | null>(null);

  useEffect(() => {
    const geo = navigator.geolocation;
    if (!geo || !window.matchMedia("(max-width: 767px), (pointer: coarse)").matches) return;
    let watch: number | undefined;
    let generation = 0;
    function stop() {
      generation++;
      if (watch !== undefined) geo.clearWatch(watch);
      watch = undefined;
    }
    function sync() {
      if (document.visibilityState !== "visible") {
        stop();
        setLocation(null);
        return;
      }
      if (watch !== undefined) return;
      const current = ++generation;
      watch = geo.watchPosition(({ coords }) => {
        if (current === generation) setLocation({ latitude: coords.latitude, longitude: coords.longitude });
      }, () => {
        if (current === generation) setLocation(null);
      }, { enableHighAccuracy: true, maximumAge: 30_000 });
    }
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => {
      document.removeEventListener("visibilitychange", sync);
      stop();
    };
  }, []);

  return <ForegroundLocation.Provider value={location}>{children}</ForegroundLocation.Provider>;
}
