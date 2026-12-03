import { ImageResponse } from "next/og";

export const size = {
  width: 180,
  height: 180,
};

export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          background: "#0E0F10",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          position: "relative",
          border: "4px solid #2A2C2E",
        }}
      >
        <div
          style={{
            width: 96,
            height: 96,
            border: "6px solid #ECEBE8",
            display: "flex",
            padding: 14,
            position: "relative",
          }}
        >
          <div
            style={{
              width: 34,
              height: 34,
              background: "#FF4D00",
            }}
          />
          <div
            style={{
              position: "absolute",
              right: 12,
              bottom: 12,
              width: 24,
              height: 24,
              borderRight: "6px solid #8A8C8F",
              borderBottom: "6px solid #8A8C8F",
            }}
          />
        </div>
      </div>
    ),
    {
      ...size,
    }
  );
}
