import { parseBrochureText } from "./brochureParser";
import { normalizeCjkRadicals } from "./pdfReader";

describe("normalizeCjkRadicals", () => {
  it("把康熙部首字轉成一般漢字，全形標點不動", () => {
    expect(normalizeCjkRadicals("中原⼤學 招⽣名額：⼯作年資")).toBe("中原大學 招生名額：工作年資");
  });

  it("轉換後 parseBrochureText 能辨識學校與系所", () => {
    const parsed = parseBrochureText(
      normalizeCjkRadicals("中原⼤學 資訊管理學系\n組別代號：5461N\n招⽣名額 23 名")
    );

    expect(parsed.school).toBe("中原大學");
    expect(parsed.department).toContain("資訊管理學系");
  });
});
