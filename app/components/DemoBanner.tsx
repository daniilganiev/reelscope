export function DemoBanner({ onCreate, onReset }: { onCreate: () => void; onReset: () => void }) {
  return (
    <section className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-3xl bg-sun/40 p-4 text-sm">
      <p className="min-w-0 flex-1 basis-72">
        <b>Это демо, ключи не нужны.</b> Авторы и цифры вымышлены. Реши по новым роликам «Беру» или «Мимо», запусти
        анализ внизу списка и получи файл. Готовый разбор уже можно посмотреть в «Отобранных».
      </p>
      <button onClick={onCreate} className="pop rounded-full bg-text px-4 py-2 font-bold text-panel">
        Попробовать на своих авторах
      </button>
      <button
        onClick={onReset}
        className="rounded-full px-3 py-2 font-semibold hover:bg-panel"
      >
        Начать демо заново
      </button>
    </section>
  )
}
