"""Makes img/app-screen.jpg for the landing page phone mockup.
The pup is shown happy, right after Gym was marked as paid.
Run with a local server on port 8765 from the repo root:  python3 tools/screenshot.py
"""
import asyncio
from playwright.async_api import async_playwright

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg = await b.new_page(viewport={'width': 390, 'height': 800}, device_scale_factor=2)
        await pg.goto('http://localhost:8765/app/')
        L = lambda js: pg.evaluate(js)
        today = await L("SummaLogic.todayISO()")
        add = lambda n: pg.evaluate("n => SummaLogic.addDays(SummaLogic.todayISO(), n)", n)
        items = [
            {'id': 'n', 'type': 'subscription', 'name': 'Netflix', 'amount': 12.99, 'period': 'monthly', 'nextDate': await add(1), 'auto': True},
            {'id': 'g', 'type': 'subscription', 'name': 'Gym', 'amount': 45, 'period': 'monthly', 'nextDate': await add(4), 'auto': False},
            {'id': 'e', 'type': 'loan', 'name': 'ESTO 3', 'amount': 63.30, 'day': int((await add(6))[8:]), 'mode': 'count',
             'firstDate': await add(6), 'lastDate': await L("SummaLogic.lastLoanDate(SummaLogic.addDays(SummaLogic.todayISO(), 6), 3)"), 'auto': False},
            {'id': 'd', 'type': 'invoice', 'name': 'Dentist', 'amount': 90, 'dueDate': await add(12)},
        ]
        await pg.evaluate("d => { localStorage.setItem('summa.v1', JSON.stringify(d)); localStorage.setItem('summa.tips', JSON.stringify({pay: true, badge: true})); }",
                          {'version': 1, 'items': items, 'paid': []})
        await pg.reload()
        await pg.wait_for_timeout(500)
        await pg.click('[data-pay="g"]')
        await pg.wait_for_timeout(700)
        await pg.evaluate("document.getElementById('toast').classList.remove('show')")   # keep the list readable
        await pg.evaluate("window.scrollTo(0, 0)")
        await pg.wait_for_timeout(400)
        await pg.screenshot(path='img/app-screen.jpg', type='jpeg', quality=88)
        await b.close()

asyncio.run(main())
