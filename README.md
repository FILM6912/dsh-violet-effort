# Violet Effort Slider

ปลั๊กอินสำหรับ [DeepSeek Harness](https://github.com/deepseek-ai/DeepSeek-Harness) ที่เปลี่ยนเมนูเลือกโมเดลในแชตให้เป็นแถบเลื่อนระดับการคิดแบบ ChatGPT

A DeepSeek Harness plugin that turns the composer model menu into a ChatGPT-style reasoning-effort slider.

![icon](icon.svg)

## ฟีเจอร์ / Features

- ลากแถบเลื่อนเพื่อเปลี่ยนระดับการคิดตามที่โมเดลรองรับ แอนิเมชันในเมนูและปุ่มโมเดลไม่มีเสียง และเฉพาะระดับสูงสุดที่ปรับได้จะแสดงไฟรอบกรอบ โดยไม่ใส่ภาพพื้นหลังในช่องพิมพ์
  Silent slider and model-button animations follow the provider's levels. Only the highest adjustable setting lights the frames; the editor background stays clear.
- สีและชื่อระดับเปลี่ยนตามระดับที่เลือก แอนิเมชันนุ่มนวล รองรับ `prefers-reduced-motion`
  The color and label follow the selected level, with smooth motion that respects reduced-motion.
- แสดงชื่อ Effort ตามที่โมเดลระบุ เช่น `Extra High` หรือ `Max` ถ้าไม่มีชื่อจะใช้ ID ของระดับนั้น
  Effort labels use the model's own names, falling back to the effort ID if unnamed.
- กดชื่อโมเดลเพื่อเปิดรายการค้นหาโมเดล (ค้นหาได้ เลือกด้วยคีย์บอร์ดได้)
  Click the model name to open a searchable, keyboard-friendly model list.
- ปุ่มสายฟ้า ⚡ สลับ **Fast / Standard** ของแชต Codex ผ่าน [dsh-plugin-subscriptions](https://github.com/V1ki/dsh-plugin-subscriptions) (เหลือง = Fast, เทา = Standard)
  The lightning button toggles the Codex session's Fast/Standard speed (yellow = Fast, grey = Standard).
- โมเดลที่ไม่มีระดับให้ปรับจะแสดงแถบพร้อมไอคอนล็อก และไม่ส่งค่า Effort ที่โมเดลไม่รองรับ
  Models without effort levels show a locked rail; unsupported effort values are never sent.
- รองรับภาษาไทย / English / 中文

## ติดตั้ง / Install

1. โคลนรีโปนี้
   Clone this repository:

   ```bash
   git clone https://github.com/FILM6912/violet-effort.git
   ```

2. ใน DeepSeek Harness ไปที่ **Plugins → Add plugin** แล้วเลือกโฟลเดอร์ `violet-effort`
   In DeepSeek Harness open **Plugins → Add plugin** and select the `violet-effort` folder.

3. รีเฟรชหน้า (Ctrl + R) แล้วเปิดเมนูเลือกโมเดลในช่องแชต
   Refresh the page (Ctrl + R) and open the model menu in the composer.

ต้องใช้ DeepSeek Harness พร้อม `@deepseek-ai/dsh-client-ui-model-selection` และปลั๊กอิน Agent preset (มีมาให้ในเวอร์ชัน Desktop)
Requires DeepSeek Harness with the model-selection UI package (bundled with the Desktop build).
ปุ่มสายฟ้าต้องมี `dsh-plugin-subscriptions` และใช้ได้กับโมเดล Codex ที่รองรับ Fast mode เท่านั้น
The lightning button additionally needs `dsh-plugin-subscriptions` and a Codex model that supports the fast tier.

## ทดสอบ / Test

```bash
node check.mjs
```

## License

[MIT](LICENSE)
