import * as FileSystem from "expo-file-system";

export interface ImuFrame {
  readonly t_ms: number;
  readonly ax: number;
  readonly ay: number;
  readonly az: number;
  readonly gx: number;
  readonly gy: number;
  readonly gz: number;
}

export interface BeamBundleInput {
  readonly gatewayPairUrl: string;
  readonly deviceModel: string;
  readonly videoUri?: string;
  readonly audioUri?: string;
  readonly imuSamples: readonly ImuFrame[];
  readonly preset: string;
}

export const beamRealBundleToStudio = async (
  input: BeamBundleInput,
): Promise<{ ok: boolean; bundle_id?: string; error?: string }> => {
  const parsed = new URL(input.gatewayPairUrl);
  const token = parsed.searchParams.get("token") ?? "";
  const uploadUrl = `${parsed.origin}/api/upload-bundle?token=${encodeURIComponent(token)}`;

  const videoBase64 = input.videoUri
    ? await FileSystem.readAsStringAsync(input.videoUri, {
        encoding: FileSystem.EncodingType.Base64,
      })
    : undefined;

  const audioBase64 = input.audioUri
    ? await FileSystem.readAsStringAsync(input.audioUri, {
        encoding: FileSystem.EncodingType.Base64,
      })
    : undefined;

  const resp = await fetch(uploadUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      device_model: input.deviceModel,
      video_base64: videoBase64,
      video_ext: "mp4",
      audio_wav_base64: audioBase64,
      imu_samples: input.imuSamples,
      rolling_shutter_readout_ms: 14.8,
      notes: `mobile_pro_preset=${input.preset}`,
    }),
  });
  return (await resp.json()) as { ok: boolean; bundle_id?: string; error?: string };
};
