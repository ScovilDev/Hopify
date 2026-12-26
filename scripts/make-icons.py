"""Регенерация иконок Hopify из icons/icon-source.png (Pillow)."""
from PIL import Image
import os
src = Image.open('icons/icon-source.png').convert('RGBA')
os.makedirs('src-tauri/icons', exist_ok=True); os.makedirs('public/icons', exist_ok=True)
for name, size in [('icon.png',512),('icon-32.png',32),('icon-128.png',128),('icon-256.png',256),('tray.png',32),('32x32.png',32),('128x128.png',128),('128x128@2x.png',256)]:
    src.resize((size,size), Image.LANCZOS).save(f'src-tauri/icons/{name}')
    if name in ('icon.png','tray.png'): src.resize((size,size), Image.LANCZOS).save(f'public/icons/{name}')
sizes = [(16,16),(24,24),(32,32),(48,48),(64,64),(128,128),(256,256)]
src.save('src-tauri/icons/icon.ico', format='ICO', sizes=sizes)
src.save('public/icons/icon.ico', format='ICO', sizes=sizes)
print('icons regenerated')
