import { expect, type Page } from "@playwright/test";

/** Use the public lineup and observed account, without reading the unrevealed fixture from the test bridge. */
export async function markNamedFieldAccount(page: Page, nextTest?: string) {
  const reader = page.getByTestId("fieldwork-reader");
  const mark = reader.getByTestId("fieldwork-mark");
  for (let step = 0; step < 32; step++) {
    const title = (await reader.locator("article h2").innerText()).trim();
    if (await mark.isVisible() && !/^(Home|Away) \d+$/.test(title)) {
      const account = (await reader.locator("article > p").nth(1).innerText()).trim();
      await mark.focus();
      await page.keyboard.press("Enter");
      await expect(mark).toBeDisabled();
      if (nextTest) {
        await reader.getByText("Add your reading", { exact:true }).click();
        await reader.getByLabel("What would you test next?").fill(nextTest);
        await reader.getByRole("button",{name:"Save reading"}).click();
      }
      return { name:title.split(" · ")[0], account };
    }
    const focus = reader.getByTestId("fieldwork-focus");
    if (await focus.isVisible()) {
      const options = await focus.locator("option").evaluateAll(nodes => nodes.map(n => ({value:(n as HTMLOptionElement).value,text:n.textContent ?? ""})));
      const known = options.find(o => /^\d+$/.test(o.value) && !/^(Home|Away) \d+$/.test(o.text));
      if (known) await focus.selectOption(known.value);
    }
    const stay = reader.getByRole("button",{name:"Stay and watch",exact:true});
    if (await stay.isVisible()) await stay.click();
    const next = reader.getByTestId("fieldwork-next");
    if (!await next.isVisible()) break;
    await next.click();
  }
  throw new Error("No named firsthand account was available in the opening assignment");
}
