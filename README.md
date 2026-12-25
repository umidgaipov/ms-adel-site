# Ms. Adel

Сайт бьюти-мастера и преподавателя в Ташкенте: https://www.ms-adel.uz/

## Состав

- `index.html` — главная страница.
- `css/styles.css`, `css/critical.css` — стили. Файлы `*.min.css` генерируются.
- `js/script.js` — меню, вкладки, ленты, просмотр фото, FAQ. `js/blog.js` — поиск и фильтры блога.
- `content/blog/*.md` — исходники статей. Папка `blog/` генерируется.
- `scripts/` — сборка и проверка.

## Команды

    npm run minify
    npm run build:blog
    npm run check:blog

Порядок важен: сначала `minify`, затем `build:blog`, затем `check:blog`.
