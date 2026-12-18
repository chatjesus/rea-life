import QRCode from "qrcode";

export const renderTerminalQr = async (text: string): Promise<string> =>
  QRCode.toString(text, {
    type: "terminal",
    small: true,
    errorCorrectionLevel: "M",
  });

export const renderCyanQrSvg = async (text: string): Promise<string> =>
  QRCode.toString(text, {
    type: "svg",
    margin: 2,
    errorCorrectionLevel: "M",
    color: {
      dark: "#00f0ff",
      light: "#070b10",
    },
  });
