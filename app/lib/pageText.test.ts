/** @jest-environment node */
import { fetchPublicPage, htmlToText, isBlockedAddress, PageFetchError } from "./pageText";
import { parseBrochureText } from "./brochureParser";

describe("isBlockedAddress", () => {
  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.50.18",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "::1",
    "fd00::1",
    "fe80::1",
    "::ffff:127.0.0.1",
  ])("封鎖 %s", (ip) => {
    expect(isBlockedAddress(ip)).toBe(true);
  });

  it.each(["8.8.8.8", "172.32.0.1", "1.1.1.1", "2606:4700:4700::1111"])(
    "放行公網位址 %s",
    (ip) => {
      expect(isBlockedAddress(ip)).toBe(false);
    }
  );
});

describe("fetchPublicPage", () => {
  it.each([
    ["file:///etc/passwd", "只支援 http"],
    ["ftp://example.com", "只支援 http"],
    ["http://user:pw@example.com", "帳號密碼"],
    ["http://127.0.0.1:3000", "內部網路"],
    ["http://[::1]/", "內部網路"],
    ["http://169.254.169.254/latest/meta-data", "內部網路"],
    ["not a url", "格式"],
  ])("拒絕 %s", async (url, message) => {
    await expect(fetchPublicPage(url)).rejects.toThrow(PageFetchError);
    await expect(fetchPublicPage(url)).rejects.toThrow(message);
  });
});

describe("htmlToText", () => {
  it("區塊標籤換行、去掉 script 與標籤、解開實體字元", () => {
    const html = `<html><script>var a=1;</script><body>
      <p>中原大學&nbsp;資訊管理學系</p><p>組別代號：5461N</p>
      <table><tr><td>書面審查</td><td>40%</td></tr><tr><td>面試</td><td>60%</td></tr></table>
      <p>A &amp; B &#20013;</p></body></html>`;

    expect(htmlToText(html)).toBe(
      "中原大學 資訊管理學系\n組別代號：5461N\n書面審查 40%\n面試 60%\nA & B 中"
    );
  });

  it("去掉導覽列、頁首、頁尾與側欄", () => {
    const html = `<header>網站導覽 系首頁</header><nav>選單 Search</nav>
      <main><p>資訊管理學系</p></main><aside>相關連結</aside><footer>版權所有</footer>`;

    expect(htmlToText(html)).toBe("資訊管理學系");
  });

  it("轉出的文字可被 parseBrochureText 辨識", () => {
    const parsed = parseBrochureText(
      htmlToText("<div>中原大學 資訊管理學系</div><div>招生名額 23 名</div><div>書面審查 40%</div>")
    );

    expect(parsed.school).toBe("中原大學");
    expect(parsed.quota).toBe("23");
  });
});
