import React, { useEffect, useRef, useState } from "react";
import {
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Accelerometer, Gyroscope } from "expo-sensors";
import { beamRealBundleToStudio, type ImuFrame } from "./src/RealBundleExporter";

const PRESETS = [
  { id: "card_riffle", label: "240FPS CARD / DICE" },
  { id: "rolling_shutter", label: "30KHZ PWM SCOPE" },
  { id: "shred_macro", label: "SHRED / UNWARP" },
  { id: "rppg_pulse", label: "RPPG HEART PULSE" },
  { id: "privacy_audit", label: "PRIVACY SHIELD" },
];

export default function App() {
  const [pairUrl, setPairUrl] = useState("https://192.168.1.10:8788/?token=");
  const [preset, setPreset] = useState("card_riffle");
  const [recording, setRecording] = useState(false);
  const [status, setStatus] = useState("Ready — paste or scan REAL Studio Pair URL");
  const [sampleCount, setSampleCount] = useState(0);

  const imuBuffer = useRef<ImuFrame[]>([]);
  const latestAccel = useRef({ x: 0, y: 0, z: -9.81 });
  const tStart = useRef(0);

  useEffect(() => {
    Accelerometer.setUpdateInterval(5); // 200 Hz target
    Gyroscope.setUpdateInterval(5);
    const accSub = Accelerometer.addListener((a) => {
      latestAccel.current = a;
    });
    const gyroSub = Gyroscope.addListener((g) => {
      if (!recording) return;
      imuBuffer.current.push({
        t_ms: Date.now() - tStart.current,
        ax: latestAccel.current.x * 9.80665,
        ay: latestAccel.current.y * 9.80665,
        az: latestAccel.current.z * 9.80665,
        gx: g.x,
        gy: g.y,
        gz: g.z,
      });
      if (imuBuffer.current.length % 10 === 0) {
        setSampleCount(imuBuffer.current.length);
      }
    });
    return () => {
      accSub.remove();
      gyroSub.remove();
    };
  }, [recording]);

  const toggleCapture = async () => {
    if (!recording) {
      imuBuffer.current = [];
      tStart.current = Date.now();
      setSampleCount(0);
      setRecording(true);
      setStatus(`Recording 200Hz IMU + sensors [${preset}]...`);
    } else {
      setRecording(false);
      setStatus("Beaming .real sensor bundle to REAL Studio...");
      try {
        const res = await beamRealBundleToStudio({
          gatewayPairUrl: pairUrl,
          deviceModel: "REAL Mobile Pro",
          imuSamples: imuBuffer.current,
          preset,
        });
        setStatus(
          res.ok
            ? `Beamed .real bundle: ${res.bundle_id ?? "ok"} (${imuBuffer.current.length} IMU frames)`
            : `Upload error: ${res.error ?? "unknown"}`,
        );
      } catch (err) {
        setStatus(`Network error: ${String(err)}`);
      }
    }
  };

  return (
    <SafeAreaView style={styles.root}>
      <Text style={styles.brand}>REAL // MOBILE PRO SENSOR PROBE</Text>
      <TextInput
        style={styles.input}
        value={pairUrl}
        onChangeText={setPairUrl}
        placeholder="https://<LAN_IP>:8788/?token=..."
        placeholderTextColor="#667d93"
        autoCapitalize="none"
      />
      <View style={styles.presetGrid}>
        {PRESETS.map((p) => (
          <TouchableOpacity
            key={p.id}
            style={[styles.chip, preset === p.id && styles.chipActive]}
            onPress={() => setPreset(p.id)}
          >
            <Text style={[styles.chipText, preset === p.id && styles.chipTextActive]}>
              {p.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
      <View style={styles.telemetry}>
        <Text style={styles.metricLabel}>200HZ IMU BUFFER</Text>
        <Text style={styles.metricValue}>{sampleCount} SAMPLES</Text>
      </View>
      <TouchableOpacity
        style={[styles.recBtn, recording && styles.recBtnActive]}
        onPress={() => void toggleCapture()}
      >
        <Text style={styles.recBtnText}>
          {recording ? "STOP & BEAM .REAL TO AGENT" : "START SENSOR CAPTURE"}
        </Text>
      </TouchableOpacity>
      <Text style={styles.status}>{status}</Text>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#070b10", padding: 18, gap: 14 },
  brand: { color: "#00f0ff", fontSize: 16, fontWeight: "800", letterSpacing: 1 },
  input: {
    backgroundColor: "#0e1722",
    borderColor: "#1d3a52",
    borderWidth: 1,
    borderRadius: 10,
    color: "#e6f4ff",
    padding: 12,
    fontSize: 12,
  },
  presetGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#1d3a52",
    backgroundColor: "#0c141f",
  },
  chipActive: { borderColor: "#00f0ff", backgroundColor: "#0a2a38" },
  chipText: { color: "#8ba6be", fontSize: 11, fontWeight: "700" },
  chipTextActive: { color: "#00f0ff" },
  telemetry: {
    backgroundColor: "#0d1623",
    borderColor: "#163047",
    borderWidth: 1,
    borderRadius: 12,
    padding: 16,
  },
  metricLabel: { color: "#7f9bb3", fontSize: 11 },
  metricValue: { color: "#18f29c", fontSize: 22, fontWeight: "800", marginTop: 4 },
  recBtn: {
    backgroundColor: "#00f0ff",
    borderRadius: 12,
    padding: 16,
    alignItems: "center",
  },
  recBtnActive: { backgroundColor: "#ff4466" },
  recBtnText: { color: "#031018", fontWeight: "900", fontSize: 14 },
  status: { color: "#a9d6ff", fontSize: 12 },
});
