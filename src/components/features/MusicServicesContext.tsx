"use client";

import { createContext, type ReactNode, useContext, useEffect, useState } from "react";
import { DEFAULT_MUSIC_SERVICES, type MusicServiceId } from "@/domain/music-services";

interface MusicServicesContextValue {
  services: MusicServiceId[];
  setServices: (next: MusicServiceId[]) => void;
}

const MusicServicesContext = createContext<MusicServicesContextValue | null>(null);

interface MusicServicesProviderProps {
  initialServices: MusicServiceId[];
  children: ReactNode;
}

export function MusicServicesProvider({ initialServices, children }: MusicServicesProviderProps) {
  const [services, setServices] = useState<MusicServiceId[]>(initialServices);
  const initialKey = initialServices.join(",");

  useEffect(() => {
    if (initialKey) {
      setServices(initialKey.split(",") as MusicServiceId[]);
    }
  }, [initialKey]);

  return (
    <MusicServicesContext.Provider value={{ services, setServices }}>
      {children}
    </MusicServicesContext.Provider>
  );
}

const FALLBACK_SERVICES: MusicServiceId[] = [...DEFAULT_MUSIC_SERVICES];
const NOOP = () => undefined;

export function useMusicServices(): MusicServicesContextValue {
  const ctx = useContext(MusicServicesContext);
  if (!ctx) {
    return { services: FALLBACK_SERVICES, setServices: NOOP };
  }
  return ctx;
}
