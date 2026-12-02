import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // อนุญาตให้หน้า /checkin ขอสิทธิ์ GPS และใช้ WebAuthn (สแกนนิ้ว) ได้
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Permissions-Policy", value: "geolocation=(self), publickey-credentials-get=(self), publickey-credentials-create=(self)" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
      {
        // โลโก้: ให้เบราว์เซอร์จำไว้ 1 ปี — ทุกที่อ้างด้วย ?v=… ถ้าเปลี่ยนรูปให้เปลี่ยนเลข v (ตอนนี้ v=3)
        // ไม่เกี่ยวกับข้อมูล HR (ข้อมูลยังดึงสดทุกครั้ง)
        source: "/kin-logo.png",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
    ];
  },
};

export default nextConfig;
