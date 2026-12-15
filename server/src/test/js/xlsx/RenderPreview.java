import freemarker.template.*;
import java.io.*;
import java.util.*;

class RenderPreview {
    public static void main(String[] args) throws Exception {
        Configuration cfg = new Configuration(Configuration.VERSION_2_3_32);
        cfg.setDirectoryForTemplateLoading(new File(args[0]));
        cfg.setDefaultEncoding("UTF-8");
        Map<String,Object> model = new HashMap<>();
        model.put("file", Map.of("name", "selection.xlsx"));
        model.put("baseUrl", args[1]);
        model.put("pdfUrl", args[1] + "selection.xlsx");
        model.put("xlsxshowtoolbar", false);
        model.put("xlsxallowEdit", Boolean.getBoolean("test.edit"));
        for (String key : "kkagent kkkey watermarkTxt watermarkFont watermarkColor".split(" ")) model.put(key, "");
        for (String key : "watermarkXSpace watermarkYSpace watermarkFontsize watermarkAlpha watermarkWidth watermarkHeight watermarkAngle".split(" ")) model.put(key, 0);
        cfg.getTemplate("officeweb.ftl").process(model, new OutputStreamWriter(System.out));
    }
}
