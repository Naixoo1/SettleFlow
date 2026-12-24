import { ImageResponse } from "next/og";

export const size = { width: 32, height: 32 };
export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#0b1f3a",
          color: "#faf7f2",
          borderRadius: 7,
          borderBottom: "3px solid #f2741f",
          fontSize: 14,
          fontWeight: 700,
        }}
      >
        SF
      </div>
    ),
    { ...size }
  );
}
