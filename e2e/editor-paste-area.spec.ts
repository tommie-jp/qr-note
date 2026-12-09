import type { Page } from '@playwright/test'
import { e2eItemId } from './env'
import { closePage, expect, memoEditor, newLoggedInPage, test } from './helpers'

// 本文の枠全体で貼り付けられること。
//
// minHeight は外枠 (.cm-editor) にしか付かず、空のノートでは編集できる
// .cm-content が 1 行ぶんしかなかった。枠の下の空き地は contenteditable の外で、
// 右クリックしてもブラウザが「貼り付け」を出さなかった。
//
// - 右クリックメニューそのものは Playwright から見えない。メニューに
//   「貼り付け」が出るかは押した点が contenteditable の中かで決まるので、
//   その当たり判定を確かめる
// - **DB には書かない。** 保存しないので、id は /edit で開くだけ
const ITEM_ID = e2eItemId(13)
// 枠の下端からこれだけ上の点を空き地の代表にする
const BOTTOM_INSET_PX = 12

function memoField(page: Page) {
  return page.locator('input[name="memo"]')
}

// 枠の左下寄りの 1 点 (本文の 1 行目からは十分離れた所)
async function blankPoint(page: Page): Promise<{ x: number; y: number }> {
  const box = await page.locator('.cm-editor').boundingBox()
  if (!box) throw new Error('.cm-editor が描かれていない')
  return { x: box.x + box.width / 2, y: box.y + box.height - BOTTOM_INSET_PX }
}

test.describe('本文の枠全体での貼り付け', () => {
  let page: Page

  test.beforeEach(async ({ browser }) => {
    page = await newLoggedInPage(browser)
    await page.goto(`/edit/${ITEM_ID}`)
    await expect(page.getByRole('button', { name: '更新', exact: true })).toBeVisible()
    await expect(memoEditor(page)).toBeVisible()
    await expect(memoField(page)).toHaveValue('')
  })

  test.afterEach(async () => {
    await closePage(page)
  })

  test('空のノートでも枠の下の空き地は contenteditable の中にある', async () => {
    // Arrange
    const { x, y } = await blankPoint(page)

    // Act
    const isEditable = await page.evaluate(
      ([px, py]) =>
        document.elementFromPoint(px, py)?.closest('[contenteditable="true"]') != null,
      [x, y],
    )

    // Assert
    expect(isEditable).toBe(true)
  })

  test('空き地で起きた貼り付けは本文に入る', async () => {
    // Arrange
    const { x, y } = await blankPoint(page)
    await page.mouse.click(x, y)

    // Act: 右クリックメニューの「貼り付け」と同じく、押した点の要素に paste が届く
    await page.evaluate(
      ([px, py]) => {
        const target = document.elementFromPoint(px, py)
        if (!target) throw new Error('点に要素が無い')
        const data = new DataTransfer()
        data.setData('text/plain', 'pasted-text')
        target.dispatchEvent(
          new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
        )
      },
      [x, y],
    )

    // Assert
    await expect(memoField(page)).toHaveValue('pasted-text')
  })
})
