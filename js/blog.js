(() => {
    const cards = [...document.querySelectorAll('.blog-card[data-category]')];
    const buttons = [...document.querySelectorAll('.blog-filter-btn[data-category]')];
    const search = document.querySelector('.blog-search-input');
    const empty = document.querySelector('.blog-empty');
    const reset = document.querySelector('.blog-reset');
    const count = document.querySelector('.blog-results-count');
    const controls = document.querySelector('.blog-controls');
    if (!buttons.length || !search || !empty || !reset || !count) return;

    const categories = new Set(['all', 'lashes', 'permanent', 'laser', 'training', 'guides']);
    const categoryFromUrl = () => {
        const value = new URL(window.location.href).searchParams.get('category');
        return categories.has(value) ? value : 'all';
    };
    let category = categoryFromUrl();
    let timer;
    const normalize = (value) => value.toLocaleLowerCase('ru').replaceAll('ё', 'е');

    function render() {
        const words = normalize(search.value).split(/\s+/).filter(Boolean);
        let visible = 0;
        cards.forEach((card) => {
            const text = normalize(card.textContent);
            const match = (category === 'all' || card.dataset.category === category)
                && words.every((word) => text.includes(word));
            card.hidden = !match;
            if (match) visible += 1;
        });
        buttons.forEach((button) => {
            button.setAttribute('aria-pressed', String(button.dataset.category === category));
        });
        empty.hidden = visible !== 0;
        count.textContent = `Найдено статей: ${visible}`;
    }

    function setCategory(value) {
        category = categories.has(value) ? value : 'all';
        const url = new URL(window.location.href);
        if (category === 'all') url.searchParams.delete('category');
        else url.searchParams.set('category', category);
        window.history.replaceState(null, '', url);
        render();
    }

    buttons.forEach((button) => button.addEventListener('click', () => setCategory(button.dataset.category)));
    search.addEventListener('input', () => {
        clearTimeout(timer);
        timer = setTimeout(render, 150);
    });
    reset.addEventListener('click', () => {
        clearTimeout(timer);
        search.value = '';
        setCategory('all');
        search.focus();
    });
    window.addEventListener('popstate', () => {
        category = categoryFromUrl();
        render();
    });
    render();
    if (controls) controls.hidden = false;
})();
