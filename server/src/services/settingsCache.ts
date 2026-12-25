import { prisma } from '../db/prisma';

export interface LiveSystemSettings {
  searchRadiusKm: number;
  requestTtlSeconds: number;
  rateLimitBroadcast: number;
  rateLimitApi: number;
  maxUploadMb: number;
  captchaEnabled: boolean;
  maintenanceMode: boolean;
  rxStrictMode: boolean;
}

const DEFAULTS: LiveSystemSettings = {
  searchRadiusKm: 3,
  requestTtlSeconds: 180,
  rateLimitBroadcast: 10,
  rateLimitApi: 120,
  maxUploadMb: 5,
  captchaEnabled: true,
  maintenanceMode: false,
  rxStrictMode: true,
};

class SettingsCache {
  private current: LiveSystemSettings = { ...DEFAULTS };

  get(): LiveSystemSettings {
    return { ...this.current };
  }

  async reloadFromDb(): Promise<LiveSystemSettings> {
    try {
      const rows = await prisma.systemSetting.findMany();
      const map = new Map(rows.map((r) => [r.settingKey, r.settingValue]));

      this.current = {
        searchRadiusKm: Number(map.get('search_radius_km') ?? DEFAULTS.searchRadiusKm),
        requestTtlSeconds: Number(
          map.get('request_ttl_seconds') ?? DEFAULTS.requestTtlSeconds
        ),
        rateLimitBroadcast: Number(
          map.get('rate_limit_broadcast') ?? DEFAULTS.rateLimitBroadcast
        ),
        rateLimitApi: Number(map.get('rate_limit_api') ?? DEFAULTS.rateLimitApi),
        maxUploadMb: Number(map.get('max_upload_mb') ?? DEFAULTS.maxUploadMb),
        captchaEnabled:
          (map.get('captcha_enabled') ?? String(DEFAULTS.captchaEnabled)) === 'true',
        maintenanceMode:
          (map.get('maintenance_mode') ?? String(DEFAULTS.maintenanceMode)) === 'true',
        rxStrictMode:
          (map.get('rx_strict_mode') ?? String(DEFAULTS.rxStrictMode)) === 'true',
      };
    } catch {
      // Keep previous cached values if DB is momentarily unavailable
    }
    return this.get();
  }
}

export const settingsCache = new SettingsCache();
