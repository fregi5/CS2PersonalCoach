import type { ProvisionalSoundRadiusConfig, SoundMaskingConfig, SoundType } from "./model.ts";

export const SOUND_MODEL_VERSION = "auditory-information-v0";
export const PROVISIONAL_SOUND_RADII: Partial<Record<SoundType, ProvisionalSoundRadiusConfig>> = Object.fromEntries([
  ["footstep", 900, "Initial engineering estimate pending real Demo/client calibration."],
  ["weapon_fire", 2_000, "Initial engineering estimate pending weapon-specific calibration."],
  ["weapon_reload", 650, "Conservative estimate; Demo PlayerSound correlation is not yet calibrated."],
  ["item_drop", 550, "Conservative estimate pending real Demo calibration."],
  ["grenade_throw", 650, "Conservative estimate pending real Demo calibration."],
  ["grenade_bounce", 850, "Conservative estimate pending surface/material calibration."],
  ["grenade_detonation", 2_200, "Initial engineering estimate pending grenade-specific calibration."],
  ["bomb_action", 1_000, "Initial engineering estimate pending client verification."],
].map(([soundType, radius, rationale]) => [soundType, { soundType, radius, source: "provisional", rationale, version: "sound-radius-provisional/1" }])) as Partial<Record<SoundType, ProvisionalSoundRadiusConfig>>;
export const SOUND_MASKING: Partial<Record<SoundType, SoundMaskingConfig>> = {
  weapon_fire: { soundType: "weapon_fire", weight: 0.78 },
  grenade_detonation: { soundType: "grenade_detonation", weight: 0.65 },
};
export const SOUND_WINDOWS = { maxListenerStateAgeTicks: 16, repetitionTicks: 32, maskingTicks: 12, trackGapTicks: 32 } as const;
