using DocumentFormat.OpenXml;
using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Validation;
using W = DocumentFormat.OpenXml.Wordprocessing;
using M = DocumentFormat.OpenXml.Math;

if (args.Length == 0) {
    Console.Error.WriteLine("Pass an exported .docx file.");
    return 2;
}
bool render = args[0] == "--word";
var failures = 0;
var validator = new OpenXmlValidator(FileFormatVersions.Office2016) {MaxNumberOfErrors=25};
foreach (string file in args.Skip(render ? 1 : 0)) {
    using var doc = WordprocessingDocument.Open(file, false);
    var main = doc.MainDocumentPart ?? throw new InvalidDataException("Missing document part");
    var body = main.Document?.Body ?? throw new InvalidDataException("Missing document body");
    var errors = validator.Validate(doc).ToList();
    foreach (var error in errors)
        Console.Error.WriteLine($"{error.Part?.Uri} {error.Path?.XPath}: {error.Description}");
    Console.WriteLine($"{Path.GetFileName(file)}: {errors.Count} errors, {body.Descendants<W.Table>().Count()} tables, " +
        $"{body.Descendants<M.OfficeMath>().Count()} equations, {main.ImageParts.Count()} images.");
    failures += errors.Count;
    if (render && errors.Count == 0 && OperatingSystem.IsWindows()) {
        int formulaCount=body.Descendants<M.OfficeMath>().Count(), tables=body.Descendants<W.Table>().Count();
        doc.Dispose();
        RenderInWord(file,formulaCount,tables);
    }
}
return failures == 0 ? 0 : 1;

// Optional compatibility test. Supply only generated test fixtures. No UI
// automation, default printer changes, macros or writes to the source document.
[System.Runtime.Versioning.SupportedOSPlatform("windows")]
static void RenderInWord(string file,int formulas,int tables) {
    string path=Path.GetFullPath(file);
    if (Path.GetExtension(path).ToLowerInvariant()!=".docx") throw new InvalidDataException("Expected a generated DOCX.");
    var type=Type.GetTypeFromProgID("Word.Application") ?? throw new InvalidOperationException("Word is not installed");
    dynamic word=Activator.CreateInstance(type)!;
    try {
        word.Visible=false;
        word.DisplayAlerts=0;
        word.AutomationSecurity=3;
        dynamic input=word.Documents.OpenNoRepairDialog(FileName:path,ConfirmConversions:false,ReadOnly:true,
          AddToRecentFiles:false,Visible:false,OpenAndRepair:false,NoEncodingDialog:true);
        try {
            int actual=input.OMaths.Count,actualTables=input.Tables.Count;
            Console.WriteLine($"Word {word.Version}: {input.ComputeStatistics(2)} pages, {actualTables} tables, {actual} editable equations, {input.InlineShapes.Count} inline objects.");
            if (actual<formulas || actualTables<tables) throw new InvalidDataException("Word did not load all native objects.");
            input.ExportAsFixedFormat(OutputFileName:Path.ChangeExtension(path,"word.pdf"),ExportFormat:17,
                OpenAfterExport:false,IncludeDocProps:false);
        } finally {input.Close(0);}
    } finally {word.Quit(0);}
}
