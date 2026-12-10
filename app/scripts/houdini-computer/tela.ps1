param(
    # Modo serviço: um pedido JSON por linha na entrada, uma resposta JSON por linha na saída (como o runtime.ps1 -Serve).
    [switch]$Serve
)
# houdini-computer: captura de tela e mouse/teclado por coordenada de tela, sem árvore de acessibilidade.
# Script auxiliar do servidor.mjs; não depende do runtime.ps1. Todo o trabalho fica no C# abaixo (HoudiniTela).
# Cópia do protótipo (prototipos/houdini-computer/tela.ps1) com as conferências do app (DESIGN_COMPUTER_USE_NO_APP):
# sessao (tela bloqueada), resolver, processoDoApp, alvoNoPonto, focoEhSenha, areaDeTransferencia, o "esperado" de
# cada ação (o processo aprovado, conferido de novo no ponto) e os protegidos fixos (Decisão 133).
#
# Coordenadas: pixels físicos da área de trabalho virtual (o processo liga o DPI por monitor V2), então a captura e o
# clique usam o mesmo espaço, mesmo com escala de 150% no Windows.

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
$utf8NoBom = New-Object System.Text.UTF8Encoding $false
[Console]::InputEncoding = $utf8NoBom
[Console]::OutputEncoding = $utf8NoBom
$OutputEncoding = $utf8NoBom

Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Web.Extensions
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName WindowsBase
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes

Add-Type -ReferencedAssemblies @(
    'System.dll',
    [System.Drawing.Bitmap].Assembly.Location,
    [System.Web.Script.Serialization.JavaScriptSerializer].Assembly.Location,
    [System.Windows.Forms.Clipboard].Assembly.Location,
    [System.Windows.Automation.AutomationElement].Assembly.Location,
    [System.Windows.Automation.ControlType].Assembly.Location,
    [System.Windows.Rect].Assembly.Location
) -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Automation;

public static class HoudiniTela {
    // ---- Win32 ---------------------------------------------------------------------------------------------------
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)] public struct LASTINPUTINFO { public uint cbSize; public uint dwTime; }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct MONITORINFOEX { public int cbSize; public RECT rcMonitor; public RECT rcWork; public uint dwFlags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string szDevice; }
    [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public INPUTUNION u; }
    [StructLayout(LayoutKind.Explicit)] public struct INPUTUNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
    [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT { public int dx, dy; public uint mouseData, dwFlags, time; public UIntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Sequential)] public struct KEYBDINPUT { public ushort wVk, wScan; public uint dwFlags, time; public UIntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct PROCESSENTRY32 { public uint dwSize, cntUsage, th32ProcessID; public IntPtr th32DefaultHeapID; public uint th32ModuleID, cntThreads, th32ParentProcessID; public int pcPriClassBase; public uint dwFlags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string szExeFile; }

    delegate bool MonitorEnumProc(IntPtr hMonitor, IntPtr hdc, ref RECT rect, IntPtr data);
    delegate bool EnumWindowsProc(IntPtr hwnd, IntPtr data);

    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr ctx);
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr ctx);
    [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr hdc, IntPtr clip, MonitorEnumProc proc, IntPtr data);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool GetMonitorInfo(IntPtr hMonitor, ref MONITORINFOEX info);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumWindowsProc proc, IntPtr data);
    [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, EnumWindowsProc proc, IntPtr data);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr hwnd, StringBuilder name, int max);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr hwnd, uint cmd);
    [DllImport("user32.dll", EntryPoint = "GetWindowLongW")] static extern int GetWindowLong(IntPtr hwnd, int index);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int max);
    [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr hwnd);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hwnd, out RECT rect);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(POINT p);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr hwnd, uint flags);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hwnd, int cmd);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr hwnd, IntPtr after, int x, int y, int cx, int cy, uint flags);
    [DllImport("user32.dll")] static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool attach);
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
    [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] inputs, int size);
    [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LASTINPUTINFO info);
    [DllImport("kernel32.dll")] static extern uint GetTickCount();
    [DllImport("user32.dll")] static extern short VkKeyScan(char ch);
    [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr hwnd);
    [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr hwnd, IntPtr hdc);
    [DllImport("gdi32.dll")] static extern bool BitBlt(IntPtr dst, int dx, int dy, int w, int h, IntPtr src, int sx, int sy, uint rop);
    [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr hwnd, IntPtr hdc, uint flags);
    [DllImport("user32.dll")] static extern int GetSystemMetrics(int index);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr hwnd, int attr, out RECT value, int size);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr hwnd, int attr, out int value, int size);
    [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint pid);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32FirstW(IntPtr snap, ref PROCESSENTRY32 e);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32NextW(IntPtr snap, ref PROCESSENTRY32 e);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
    [DllImport("advapi32.dll")] static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);
    [DllImport("advapi32.dll")] static extern bool GetTokenInformation(IntPtr token, int cls, IntPtr info, int len, out int retLen);
    [DllImport("advapi32.dll")] static extern IntPtr GetSidSubAuthority(IntPtr sid, uint index);
    [DllImport("advapi32.dll")] static extern IntPtr GetSidSubAuthorityCount(IntPtr sid);
    [DllImport("user32.dll", SetLastError = true)] static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);
    [DllImport("user32.dll", SetLastError = true)] static extern bool CloseDesktop(IntPtr desktop);
    [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool GetUserObjectInformation(IntPtr obj, int index, StringBuilder info, int length, out int needed);
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr process, int flags, StringBuilder name, ref int size);

    const uint INPUT_MOUSE = 0, INPUT_KEYBOARD = 1;
    const uint MOVE = 0x0001, LDOWN = 0x0002, LUP = 0x0004, RDOWN = 0x0008, RUP = 0x0010, MDOWN = 0x0020, MUP = 0x0040, WHEEL = 0x0800, HWHEEL = 0x1000, VIRTUALDESK = 0x4000, ABSOLUTE = 0x8000;
    const uint KEYUP = 0x0002, UNICODE = 0x0004, EXTENDED = 0x0001;

    static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue, RecursionLimit = 64 };
    static readonly string[] Bloqueados = { "1password", "bitwarden", "dashlane", "lastpass", "nordpass", "proton pass" };
    static readonly string[] CascasDoSistema = { "explorer", "svchost", "services", "wininit", "winlogon", "csrss", "smss", "system", "userinit", "sihost", "runtimebroker" };
    static HashSet<int> protegidosPid;
    static HashSet<string> protegidosNome = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
    static List<string> protegidosDescricao = new List<string>();

    // Nomes fixos que nunca recebem entrada (Decisão 133): o Houdini e o serviço de terminais. Sem variável de ambiente.
    static readonly string[] ProtegidosFixos = { "houdini", "terminais" };
    // Clientes de área de trabalho remota: o "esperado" deles leva também o título (Decisão 148).
    static readonly string[] ClientesRemotos = { "mstsc", "msrdc" };

    // ---- Entrada do serviço --------------------------------------------------------------------------------------
    // appExe: o executável do app (HOUDINI_COMPUTER_APP_EXE), protegido junto com os nomes fixos e os ancestrais.
    public static void Iniciar(string appExe) {
        try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch {}
        try { SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch {}
        var nomes = new List<string>(ProtegidosFixos);
        if (!string.IsNullOrWhiteSpace(appExe)) nomes.Add(Path.GetFileNameWithoutExtension(appExe.Trim()));
        foreach (var n in nomes) if (n.Length > 0 && protegidosNome.Add(n)) protegidosDescricao.Add(n);
        protegidosPid = Ancestrais();
    }

    public static string Tratar(string linha) {
        object requestId = null;
        Dictionary<string, object> resposta;
        var relogio = Stopwatch.StartNew();
        try {
            var op = Json.DeserializeObject(linha) as Dictionary<string, object>;
            if (op == null) throw new Exception("pedido não é um objeto JSON");
            op.TryGetValue("requestId", out requestId);
            try { SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch {}
            resposta = Executar(op);
        } catch (Exception e) {
            resposta = new Dictionary<string, object> { { "ok", false }, { "error", e.Message } };
            if (requestId == null) {
                var m = System.Text.RegularExpressions.Regex.Match(linha ?? "", "\"requestId\"\\s*:\\s*(\\d+)");
                if (m.Success) requestId = long.Parse(m.Groups[1].Value);
            }
        }
        resposta["ms"] = relogio.ElapsedMilliseconds;
        if (requestId != null) resposta["requestId"] = requestId;
        return Json.Serialize(resposta);
    }

    // Pedido em curso: o ConferirAlvo lê dele o "esperado" (o loop do -Serve trata um pedido por vez).
    static Dictionary<string, object> opAtual;

    static Dictionary<string, object> Executar(Dictionary<string, object> op) {
        opAtual = op;
        var tool = Texto(op, "tool");
        switch (tool) {
            case "monitores": return Ok("monitores", Monitores());
            case "capturar": return Capturar(op);
            case "clicar": try { return Clicar(op); } finally { MarcarPropria(); }
            case "mover": try { return Mover(op); } finally { MarcarPropria(); }
            case "arrastar": try { return Arrastar(op); } finally { MarcarPropria(); }
            case "rolar": try { return Rolar(op); } finally { MarcarPropria(); }
            case "digitar": try { return Digitar(op); } finally { MarcarPropria(); }
            case "teclas": try { return Teclas(op); } finally { MarcarPropria(); }
            case "quietude": return Quietude(op);
            case "sessao": return Sessao();
            case "resolver": return Resolver(Texto(op, "app"));
            case "processoDoApp": return ProcessoDoApp(op);
            case "alvoNoPonto": return AlvoNoPonto(op);
            case "focoEhSenha": return FocoEhSenha(op);
            case "areaDeTransferencia": return AreaDeTransferencia();
            default: throw new Exception("ferramenta desconhecida: " + tool);
        }
    }

    // ---- Conferências do servidor (DESIGN_COMPUTER_USE_NO_APP) ------------------------------------------------------

    // S1 (Decisão 146): o tique da última entrada que este processo mandou. O SendInput do agente também zera o
    // GetLastInputInfo, então só conta como da pessoa a entrada que veio depois da nossa.
    static uint ultimaPropria = 0;
    static bool temPropria = false;
    static void MarcarPropria() { ultimaPropria = GetTickCount(); temPropria = true; }

    static uint UltimaEntrada() {
        var i = new LASTINPUTINFO();
        i.cbSize = (uint)Marshal.SizeOf(typeof(LASTINPUTINFO));
        return GetLastInputInfo(ref i) ? i.dwTime : 0;
    }

    // Quietude (S1): antes de cada ação real, entrada da pessoa nos últimos 2 s faz esperar até 2 s sem entrada, no
    // máximo 10 s, e então segue. "proprioHaMs": há quanto terminou a última ação real do servidor, que pode ter ido
    // pelo runtime.ps1 (outro processo). Devolve quanto esperou ("pausou_ms", 0 sem espera).
    static Dictionary<string, object> Quietude(Dictionary<string, object> op) {
        var agora = GetTickCount();
        uint propria = ultimaPropria;
        bool tem = temPropria;
        if (Tem(op, "proprioHaMs")) {
            var ha = (uint)Math.Max(0, Math.Min(Num(op, "proprioHaMs"), 3600000));
            var doServidor = unchecked(agora - ha);
            if (!tem || unchecked((int)(doServidor - propria)) > 0) { propria = doServidor; tem = true; }
        }
        var janela = (uint)Math.Max(0, Num(op, "janelaMs", 2000));
        var limite = (long)Math.Max(0, Num(op, "limiteMs", 10000));
        var relogio = System.Diagnostics.Stopwatch.StartNew();
        var esperou = false;
        while (true) {
            var ultima = UltimaEntrada();
            var parada = unchecked(GetTickCount() - ultima);
            var alheia = ultima != 0 && parada < janela && (!tem || unchecked((int)(ultima - propria)) > 150);
            if (!alheia || relogio.ElapsedMilliseconds >= limite) break;
            esperou = true;
            System.Threading.Thread.Sleep(100);
        }
        return Ok("pausou_ms", esperou ? relogio.ElapsedMilliseconds : 0L);
    }

    // Tela bloqueada (R6, Decisão 141): só a área de trabalho "Default" recebe entrada. Falha ao abrir, ou outro nome
    // (Winlogon com a estação bloqueada, a tela do UAC), conta como bloqueada.
    static Dictionary<string, object> Sessao() {
        var h = OpenInputDesktop(0, false, 0x0001); // DESKTOP_READOBJECTS
        if (h == IntPtr.Zero) return Ok("livre", false, "nome", null, "erro", Marshal.GetLastWin32Error());
        try {
            var sb = new StringBuilder(256); int precisa;
            if (!GetUserObjectInformation(h, 2, sb, sb.Capacity * 2, out precisa)) return Ok("livre", false, "nome", null, "erro", Marshal.GetLastWin32Error());
            var nome = sb.ToString();
            return Ok("livre", string.Equals(nome, "Default", StringComparison.OrdinalIgnoreCase), "nome", nome);
        } finally { CloseDesktop(h); }
    }

    // Caminho do executável de um processo (vale também para os apps da Loja, que o MainModule não alcança).
    static string CaminhoDoProcesso(int pid) {
        var p = OpenProcess(0x1000, false, pid); // PROCESS_QUERY_LIMITED_INFORMATION
        if (p == IntPtr.Zero) return null;
        try {
            var sb = new StringBuilder(1024); int n = sb.Capacity;
            return QueryFullProcessImageName(p, 0, sb, ref n) ? sb.ToString(0, n) : null;
        } finally { CloseHandle(p); }
    }

    // Identidade do app (Decisão 131): o nome do executável, minúsculo e sem ".exe".
    static string ExecutavelDe(int pid) {
        var caminho = CaminhoDoProcesso(pid);
        var nome = caminho != null ? Path.GetFileNameWithoutExtension(caminho) : NomeDoProcesso(pid);
        return (nome ?? "?").ToLowerInvariant();
    }

    // M5: os apps da Loja (Calculadora, Configurações) aparecem numa moldura do ApplicationFrameHost; o app real é o
    // dono da janela de dentro (Windows.UI.Core.CoreWindow). Com o app suspenso ou minimizado, a CoreWindow sai da
    // moldura e vira janela de topo com o mesmo título. Sem nenhuma das duas, fica a moldura, que a lista negada recusa:
    // aprovar a moldura aprovaria todos os apps da Loja de uma vez.
    static int PidDoApp(IntPtr raiz) {
        var pid = PidDe(raiz);
        if (!string.Equals(NomeDoProcesso(pid), "ApplicationFrameHost", StringComparison.OrdinalIgnoreCase)) return pid;
        var real = pid;
        EnumChildWindows(raiz, (h, d) => {
            var p = PidDe(h);
            if (p == 0 || p == pid) return true;
            real = p;
            return false;
        }, IntPtr.Zero);
        if (real != pid) return real;
        var titulo = TituloDe(raiz);
        if (titulo.Length == 0) return pid;
        EnumWindows((h, d) => {
            var c = new StringBuilder(64); GetClassName(h, c, c.Capacity);
            if (c.ToString() != "Windows.UI.Core.CoreWindow" || TituloDe(h) != titulo) return true;
            var p = PidDe(h);
            if (p == 0 || p == pid) return true;
            real = p;
            return false;
        }, IntPtr.Zero);
        return real;
    }

    static Dictionary<string, object> Identidade(IntPtr raiz) {
        var j = Janela(raiz);
        if (j == null) return null;
        // "pid" continua o dono da janela (o runtime acha a janela por ele); a identidade é a do app de dentro.
        var pid = PidDoApp(raiz);
        if (pid != (int)j["pid"]) { j["moldura"] = true; j["pidDoApp"] = pid; }
        j["executavel"] = ExecutavelDe(pid);
        var caminho = CaminhoDoProcesso(pid);
        j["caminho"] = caminho;
        j["nome"] = DescricaoDe(caminho);
        return j;
    }

    // O nome que o cartão mostra (S2): a descrição do executável ("Microsoft Excel"); nulo sem ela.
    static string DescricaoDe(string caminho) {
        if (string.IsNullOrEmpty(caminho)) return null;
        try {
            var d = System.Diagnostics.FileVersionInfo.GetVersionInfo(caminho).FileDescription;
            return string.IsNullOrWhiteSpace(d) ? null : d.Trim();
        } catch { return null; }
    }

    // A mesma busca do launch_app do runtime (Resolve-OrcaLaunchExecutable): caminho absoluto, PATH e App Paths.
    static Dictionary<string, object> Resolver(string consulta) {
        var q = (consulta ?? "").Trim().Trim('"');
        if (q.Length == 0) throw new Exception("appNotFound(\"\")");
        string achado = null;
        if (Path.IsPathRooted(q)) { if (File.Exists(q)) achado = q; }
        else {
            var exe = q.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? q : q + ".exe";
            foreach (var pasta in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';')) {
                if (string.IsNullOrWhiteSpace(pasta)) continue;
                try { var c = Path.Combine(Environment.ExpandEnvironmentVariables(pasta.Trim().Trim('"')), exe); if (File.Exists(c)) { achado = c; break; } } catch {}
            }
            if (achado == null) {
                foreach (var raiz in new[] { Microsoft.Win32.Registry.CurrentUser, Microsoft.Win32.Registry.LocalMachine }) {
                    try {
                        using (var k = raiz.OpenSubKey("SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\" + exe)) {
                            var v = k == null ? null : k.GetValue("") as string;
                            if (string.IsNullOrWhiteSpace(v)) continue;
                            var c = Environment.ExpandEnvironmentVariables(v.Trim().Trim('"'));
                            if (File.Exists(c)) { achado = c; break; }
                        }
                    } catch {}
                }
            }
        }
        if (achado == null) return Ok("caminho", null, "executavel", null);
        var cheio = Path.GetFullPath(achado);
        return Ok("caminho", cheio, "executavel", Path.GetFileNameWithoutExtension(cheio).ToLowerInvariant());
    }

    // O processo que o runtime escolheria para "app" (Find-OrcaProcess: processos com janela principal, por nome e id;
    // nome do processo, "nome.exe", título igual ou contendo, "pid:N"); com "janela", o dono da janela.
    static Dictionary<string, object> ProcessoDoApp(Dictionary<string, object> op) {
        IntPtr h = IntPtr.Zero;
        if (Tem(op, "janela")) h = Raiz(JanelaDoPedido(op, "janela"));
        else {
            var consulta = (Texto(op, "app") ?? "").Trim();
            if (consulta.Length == 0) throw new Exception("appNotFound(\"\")");
            var agulha = consulta; var porPid = agulha.StartsWith("pid:", StringComparison.OrdinalIgnoreCase);
            if (porPid) agulha = agulha.Substring(4);
            var lista = new List<Process>();
            foreach (var p in Process.GetProcesses()) { try { if (p.MainWindowHandle != IntPtr.Zero) lista.Add(p); } catch {} }
            lista.Sort((a, b) => { var c = string.Compare(a.ProcessName, b.ProcessName, StringComparison.OrdinalIgnoreCase); return c != 0 ? c : a.Id.CompareTo(b.Id); });
            Process achado = null; int pidAlvo;
            if (int.TryParse(agulha, out pidAlvo)) achado = lista.Find(p => p.Id == pidAlvo);
            if (achado == null && !porPid) {
                var nome = agulha.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? agulha.Substring(0, agulha.Length - 4) : agulha;
                achado = lista.Find(p => {
                    string titulo = ""; try { titulo = p.MainWindowTitle ?? ""; } catch {}
                    return string.Equals(p.ProcessName, nome, StringComparison.OrdinalIgnoreCase)
                        || string.Equals(p.ProcessName + ".exe", agulha, StringComparison.OrdinalIgnoreCase)
                        || string.Equals(titulo, agulha, StringComparison.OrdinalIgnoreCase)
                        || (titulo.Length > 0 && titulo.IndexOf(agulha, StringComparison.OrdinalIgnoreCase) >= 0);
                });
            }
            if (achado != null) h = achado.MainWindowHandle;
            // M5: o app da Loja não tem janela principal própria (ela é a moldura do ApplicationFrameHost): vale a
            // moldura cujo app de dentro tem o nome pedido ("calculatorapp").
            else if (!porPid) h = MolduraDoApp(agulha.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? agulha.Substring(0, agulha.Length - 4) : agulha);
            if (h == IntPtr.Zero) throw new Exception("appNotFound(\"" + consulta + "\")");
        }
        if (h == IntPtr.Zero) throw new Exception("windowNotFound: a janela não existe mais");
        return Ok("alvo", Identidade(h));
    }

    static IntPtr MolduraDoApp(string nome) {
        var achada = IntPtr.Zero;
        EnumWindows((h, d) => {
            if (!IsWindowVisible(h)) return true;
            var dono = PidDe(h);
            if (!string.Equals(NomeDoProcesso(dono), "ApplicationFrameHost", StringComparison.OrdinalIgnoreCase)) return true;
            var app = PidDoApp(h);
            if (app == dono || !string.Equals(NomeDoProcesso(app), nome, StringComparison.OrdinalIgnoreCase)) return true;
            achada = h;
            return false;
        }, IntPtr.Zero);
        return achada;
    }

    // Elemento da UI Automation no ponto: nome, tipo e IsPassword (R3). Nulo quando a UI Automation não responde.
    static Dictionary<string, object> ElementoNoPonto(int x, int y) {
        try {
            var e = AutomationElement.FromPoint(new System.Windows.Point(x, y));
            if (e == null) return null;
            var c = e.Current;
            return new Dictionary<string, object> {
                { "nome", c.Name ?? "" }, { "tipo", c.ControlType == null ? "" : c.ControlType.ProgrammaticName.Replace("ControlType.", "") },
                { "senha", c.IsPassword }, { "pid", c.ProcessId }
            };
        } catch { return null; }
    }

    // O app que um clique por coordenada atingiria (Decisão 131), sem trazer nada para a frente. Com "janela" e rx,ry
    // (captura de janela), o alvo é a própria janela: o clique a traz antes de enviar.
    static Dictionary<string, object> AlvoNoPonto(Dictionary<string, object> op) {
        var janela = JanelaDoPedido(op, "janela");
        POINT p; IntPtr raiz;
        if (janela != IntPtr.Zero) {
            raiz = Raiz(janela);
            var r = Moldura(raiz);
            p = new POINT { X = (int)Math.Round(r.Left + Num(op, "rx")), Y = (int)Math.Round(r.Top + Num(op, "ry")) };
        } else {
            p = new POINT { X = (int)Math.Round(Num(op, "x")), Y = (int)Math.Round(Num(op, "y")) };
            raiz = RaizNoPonto(p.X, p.Y);
        }
        if (raiz == IntPtr.Zero) throw new Exception("sem_janela: não há janela no ponto; nada foi enviado");
        var alvo = Identidade(raiz);
        var elemento = ElementoNoPonto(p.X, p.Y);
        // Ponto coberto por outra janela: o elemento lido é o de cima, não o do alvo.
        if (elemento != null && (int)elemento["pid"] != (int)alvo["pid"]) elemento = null;
        return Ok("alvo", alvo, "elemento", elemento, "x", p.X, "y", p.Y);
    }

    // O foco está num campo de senha (R3, Decisão 132)? Com "trazer", traz a janela antes de ler, como o screen_type.
    // Sem "trazer", só lê se a janela da frente for do mesmo processo; senão "senha" volta nulo.
    static Dictionary<string, object> FocoEhSenha(Dictionary<string, object> op) {
        var alvo = Raiz(JanelaDoPedido(op, "janela"));
        if (alvo == IntPtr.Zero) throw new Exception("sem_alvo: falta a janela; nada foi enviado");
        var trazer = Tem(op, "trazer") && Convert.ToBoolean(op["trazer"]);
        if (trazer) {
            ConferirAlvo(alvo, "na janela alvo");
            if (Trazer(alvo, true, () => MesmoProcesso(Raiz(GetForegroundWindow()), alvo)) == null)
                throw new Exception("window_not_focused: o Windows não deixou trazer " + NomeDoProcesso(PidDe(alvo)) + " para a frente para conferir o campo em foco; nada foi enviado");
        } else if (!MesmoProcesso(Raiz(GetForegroundWindow()), alvo)) return Ok("senha", null);
        try {
            var e = AutomationElement.FocusedElement;
            if (e == null) return Ok("senha", false, "tipo", "");
            var c = e.Current;
            return Ok("senha", c.IsPassword, "tipo", c.ControlType == null ? "" : c.ControlType.ProgrammaticName.Replace("ControlType.", ""), "nome", c.Name ?? "");
        } catch (Exception ex) {
            throw new Exception("foco_ilegivel: não deu para ler o campo em foco (" + ex.Message + "); nada foi enviado");
        }
    }

    // Texto da área de transferência, para o servidor conferir antes de um atalho de colar (Decisão 147, barreira 3).
    static Dictionary<string, object> AreaDeTransferencia() {
        var texto = EmSta(() => System.Windows.Forms.Clipboard.ContainsText() ? System.Windows.Forms.Clipboard.GetText() : null);
        return Ok("texto", texto);
    }

    // Título de cliente remoto cortado como o tituloDoRemoto do travas.mjs: até o primeiro " - " ou "[", sem acento,
    // minúsculo.
    static string TituloDoRemoto(string titulo) {
        var t = titulo ?? "";
        var i = t.IndexOf(" - ", StringComparison.Ordinal); if (i >= 0) t = t.Substring(0, i);
        i = t.IndexOf('['); if (i >= 0) t = t.Substring(0, i);
        var sb = new StringBuilder();
        foreach (var ch in t.Normalize(NormalizationForm.FormD)) if (CharUnicodeInfo.GetUnicodeCategory(ch) != UnicodeCategory.NonSpacingMark) sb.Append(ch);
        return sb.ToString().ToLowerInvariant().Trim();
    }

    // Re-conferência no ponto (Decisão 131): a janela que vai receber a entrada ainda é do processo aprovado.
    static void ConferirEsperado(IntPtr raiz, Dictionary<string, object> op, string onde) {
        var esperado = Texto(op, "esperado");
        if (string.IsNullOrEmpty(esperado)) return;
        var partes = esperado.Split(new[] { '|' }, 2);
        var exe = ExecutavelDe(PidDoApp(raiz));
        var ok = string.Equals(exe, partes[0], StringComparison.OrdinalIgnoreCase);
        if (ok && Array.IndexOf(ClientesRemotos, exe) >= 0) ok = partes.Length == 2 && TituloDoRemoto(TituloDe(raiz)) == partes[1];
        if (!ok) throw new Exception("alvo_mudou: " + onde + " agora está " + exe + " (\"" + TituloDe(raiz) + "\"), e não o app aprovado (" + esperado + "); nada foi enviado");
    }

    // ---- Leitura dos argumentos ----------------------------------------------------------------------------------
    static string Texto(Dictionary<string, object> op, string k) { object v; return op.TryGetValue(k, out v) && v != null ? Convert.ToString(v, System.Globalization.CultureInfo.InvariantCulture) : null; }
    static bool Tem(Dictionary<string, object> op, string k) { object v; return op.TryGetValue(k, out v) && v != null; }
    static double Num(Dictionary<string, object> op, string k) {
        object v;
        if (!op.TryGetValue(k, out v) || v == null) throw new Exception("falta " + k);
        return Convert.ToDouble(v, System.Globalization.CultureInfo.InvariantCulture);
    }
    static double Num(Dictionary<string, object> op, string k, double padrao) { return Tem(op, k) ? Num(op, k) : padrao; }
    static Dictionary<string, object> Ok(params object[] pares) {
        var d = new Dictionary<string, object> { { "ok", true } };
        for (int i = 0; i + 1 < pares.Length; i += 2) d[(string)pares[i]] = pares[i + 1];
        return d;
    }

    // ---- Monitores -----------------------------------------------------------------------------------------------
    static List<Dictionary<string, object>> Monitores() {
        var lista = new List<Dictionary<string, object>>();
        EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, (IntPtr h, IntPtr dc, ref RECT r, IntPtr d) => {
            var info = new MONITORINFOEX(); info.cbSize = Marshal.SizeOf(typeof(MONITORINFOEX));
            GetMonitorInfo(h, ref info);
            var m = info.rcMonitor;
            lista.Add(new Dictionary<string, object> {
                { "x", m.Left }, { "y", m.Top }, { "width", m.Right - m.Left }, { "height", m.Bottom - m.Top },
                { "primary", (info.dwFlags & 1) != 0 }, { "device", info.szDevice }
            });
            return true;
        }, IntPtr.Zero);
        // Principal primeiro, depois da esquerda para a direita: o índice fica estável entre chamadas.
        lista.Sort((a, b) => {
            var pa = (bool)a["primary"]; var pb = (bool)b["primary"];
            if (pa != pb) return pa ? -1 : 1;
            var c = ((int)a["x"]).CompareTo((int)b["x"]);
            return c != 0 ? c : ((int)a["y"]).CompareTo((int)b["y"]);
        });
        for (int i = 0; i < lista.Count; i++) lista[i]["index"] = i;
        return lista;
    }

    // ---- Janelas e processos -------------------------------------------------------------------------------------
    static string TituloDe(IntPtr h) { var n = GetWindowTextLength(h); var sb = new StringBuilder(n + 1); GetWindowText(h, sb, sb.Capacity); return sb.ToString(); }
    static int PidDe(IntPtr h) { uint pid; GetWindowThreadProcessId(h, out pid); return (int)pid; }
    static string NomeDoProcesso(int pid) { try { using (var p = Process.GetProcessById(pid)) return p.ProcessName; } catch { return "?"; } }
    static IntPtr Raiz(IntPtr h) { if (h == IntPtr.Zero) return h; var r = GetAncestor(h, 2); return r == IntPtr.Zero ? h : r; }
    static bool Encoberta(IntPtr h) { int c; return DwmGetWindowAttribute(h, 14, out c, 4) == 0 && c != 0; }

    static RECT Moldura(IntPtr h) {
        RECT r;
        // Why: GetWindowRect inclui a borda invisível de redimensionar; a moldura do DWM é o que aparece na tela.
        if (DwmGetWindowAttribute(h, 9, out r, Marshal.SizeOf(typeof(RECT))) == 0 && r.Right > r.Left) return r;
        GetWindowRect(h, out r);
        return r;
    }

    static Dictionary<string, object> Janela(IntPtr h) {
        if (h == IntPtr.Zero) return null;
        var pid = PidDe(h); var r = Moldura(h);
        return new Dictionary<string, object> {
            { "hwnd", h.ToInt64() }, { "titulo", TituloDe(h) }, { "processo", NomeDoProcesso(pid) }, { "pid", pid },
            { "x", r.Left }, { "y", r.Top }, { "width", r.Right - r.Left }, { "height", r.Bottom - r.Top }
        };
    }

    static IntPtr AcharJanela(string consulta) {
        var q = (consulta ?? "").Trim();
        if (q.Length == 0) throw new Exception("appNotFound(\"\")");
        int pidAlvo = -1;
        if (q.StartsWith("pid:", StringComparison.OrdinalIgnoreCase)) {
            if (!int.TryParse(q.Substring(4), out pidAlvo)) throw new Exception("appNotFound(\"" + consulta + "\")");
        }
        var nome = q.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? q.Substring(0, q.Length - 4) : q;
        IntPtr achada = IntPtr.Zero;
        var nomes = new Dictionary<int, string>();
        EnumWindows((h, d) => {
            if (!IsWindowVisible(h) || Encoberta(h) || IsIconic(h)) return true;
            if (GetWindow(h, 4) != IntPtr.Zero) return true; // tem dono: diálogo ou popup de outra janela
            if ((GetWindowLong(h, -20) & 0x80) != 0) return true; // WS_EX_TOOLWINDOW
            var r = Moldura(h); if (r.Right - r.Left < 50 || r.Bottom - r.Top < 50) return true;
            var pid = PidDe(h);
            if (pidAlvo >= 0) { if (pid == pidAlvo) { achada = h; return false; } return true; }
            string pn; if (!nomes.TryGetValue(pid, out pn)) { pn = NomeDoProcesso(pid); nomes[pid] = pn; }
            var titulo = TituloDe(h);
            if (string.Equals(pn, nome, StringComparison.OrdinalIgnoreCase) || (titulo.Length > 0 && titulo.IndexOf(q, StringComparison.OrdinalIgnoreCase) >= 0)) { achada = h; return false; }
            return true;
        }, IntPtr.Zero);
        if (achada == IntPtr.Zero) throw new Exception("appNotFound(\"" + consulta + "\"): nenhuma janela visível e não minimizada");
        return achada;
    }

    static IntPtr JanelaDoPedido(Dictionary<string, object> op, string chaveHwnd) {
        if (Tem(op, chaveHwnd)) {
            var h = new IntPtr(Convert.ToInt64(op[chaveHwnd]));
            if (!IsWindow(h)) throw new Exception("windowNotFound(" + op[chaveHwnd] + "): a janela fechou; faça uma captura nova");
            return h;
        }
        return IntPtr.Zero;
    }

    static int Integridade(int pid) {
        var p = OpenProcess(0x1000, false, pid); if (p == IntPtr.Zero) return -1;
        IntPtr token = IntPtr.Zero, buf = IntPtr.Zero;
        try {
            if (!OpenProcessToken(p, 0x0008, out token)) return -1;
            int len; GetTokenInformation(token, 25, IntPtr.Zero, 0, out len); if (len <= 0) return -1;
            buf = Marshal.AllocHGlobal(len);
            if (!GetTokenInformation(token, 25, buf, len, out len)) return -1;
            var sid = Marshal.ReadIntPtr(buf);
            int n = Marshal.ReadByte(GetSidSubAuthorityCount(sid)); if (n <= 0) return -1;
            return Marshal.ReadInt32(GetSidSubAuthority(sid, (uint)(n - 1)));
        } finally { if (buf != IntPtr.Zero) Marshal.FreeHGlobal(buf); if (token != IntPtr.Zero) CloseHandle(token); CloseHandle(p); }
    }

    // Processos acima deste na árvore (o node do servidor, o terminal, o app que hospeda o terminal), sem as cascas do Windows.
    static HashSet<int> Ancestrais() {
        var pai = new Dictionary<int, int>(); var nome = new Dictionary<int, string>();
        var snap = CreateToolhelp32Snapshot(2, 0);
        try {
            var e = new PROCESSENTRY32(); e.dwSize = (uint)Marshal.SizeOf(typeof(PROCESSENTRY32));
            if (Process32FirstW(snap, ref e)) {
                do { pai[(int)e.th32ProcessID] = (int)e.th32ParentProcessID; nome[(int)e.th32ProcessID] = Path.GetFileNameWithoutExtension(e.szExeFile); }
                while (Process32NextW(snap, ref e));
            }
        } finally { CloseHandle(snap); }
        var r = new HashSet<int>();
        int atual = Process.GetCurrentProcess().Id;
        for (int i = 0; i < 32 && pai.ContainsKey(atual); i++) {
            var p = pai[atual];
            if (p == 0 || r.Contains(p) || !nome.ContainsKey(p)) break;
            if (Array.IndexOf(CascasDoSistema, nome[p].ToLowerInvariant()) >= 0) break;
            r.Add(p); protegidosDescricao.Add(nome[p] + " (pid " + p + ")");
            atual = p;
        }
        return r;
    }

    // Recusa entrada para janela protegida; devolve a janela raiz com seus dados.
    static void ConferirAlvo(IntPtr raiz, string onde) {
        if (raiz == IntPtr.Zero) throw new Exception("sem_janela: não há janela " + onde + "; nada foi enviado");
        var pid = PidDe(raiz); var proc = NomeDoProcesso(pid); var titulo = TituloDe(raiz);
        foreach (var b in Bloqueados) {
            if (proc.ToLowerInvariant().Contains(b) || titulo.ToLowerInvariant().Contains(b))
                throw new Exception("appBlocked(\"" + proc + "\"): gerenciador de senhas; nada foi enviado");
        }
        if (protegidosPid.Contains(pid) || protegidosNome.Contains(proc))
            throw new Exception("alvo_protegido: " + onde + " está " + proc + " (\"" + titulo + "\"), que hospeda este agente; clicar ou digitar nele mexeria no próprio terminal. Nada foi enviado");
        var alvo = Integridade(pid); var meu = Integridade(Process.GetCurrentProcess().Id);
        if (alvo >= 0 && meu >= 0 && alvo > meu)
            throw new Exception("target_elevated: " + proc + " roda como administrador e o Windows bloqueia a entrada vinda daqui; nada foi enviado");
        if (opAtual != null) ConferirEsperado(raiz, opAtual, onde);
    }

    static IntPtr RaizNoPonto(int x, int y) { return Raiz(WindowFromPoint(new POINT { X = x, Y = y })); }
    static bool MesmoProcesso(IntPtr a, IntPtr b) { return a != IntPtr.Zero && b != IntPtr.Zero && PidDe(a) == PidDe(b); }

    // ---- Trazer para a frente --------------------------------------------------------------------------------------
    // Escada, da mais leve à mais forte. Devolve o degrau que funcionou ou null.
    //  1) SetForegroundWindow simples (o Windows costuma recusar porque este processo não é o da frente);
    //  2) AttachThreadInput com a thread da janela da frente, BringWindowToTop e SetForegroundWindow;
    //  3) só para o mouse: subir a janela na ordem Z sem ativar (TOPMOST e volta), e o próprio clique a ativa.
    static string Trazer(IntPtr alvo, bool precisaDoFoco, Func<bool> pronto) {
        if (pronto()) return "ja_estava";
        if (IsIconic(alvo)) { ShowWindow(alvo, 9); Thread.Sleep(150); if (pronto()) return "restaurada"; }
        SetForegroundWindow(alvo);
        if (Esperar(pronto, 200)) return "setforeground";
        var frente = GetForegroundWindow();
        uint pidFrente; var threadFrente = GetWindowThreadProcessId(frente, out pidFrente);
        var minha = GetCurrentThreadId();
        if (threadFrente != 0 && threadFrente != minha && AttachThreadInput(minha, threadFrente, true)) {
            try { BringWindowToTop(alvo); SetForegroundWindow(alvo); }
            finally { AttachThreadInput(minha, threadFrente, false); }
            if (Esperar(pronto, 250)) return "attachthreadinput";
        }
        if (!precisaDoFoco) {
            const uint semMoverSemAtivar = 0x0001 | 0x0002 | 0x0010; // NOSIZE | NOMOVE | NOACTIVATE
            SetWindowPos(alvo, new IntPtr(-1), 0, 0, 0, 0, semMoverSemAtivar);
            SetWindowPos(alvo, new IntPtr(-2), 0, 0, 0, 0, semMoverSemAtivar);
            if (Esperar(pronto, 250)) return "ordem_z";
        }
        return null;
    }

    static bool Esperar(Func<bool> pronto, int ms) {
        var t = Stopwatch.StartNew();
        while (t.ElapsedMilliseconds < ms) { if (pronto()) return true; Thread.Sleep(25); }
        return pronto();
    }

    // Converte o ponto do pedido em pixel de tela e garante que ele cai na janela certa.
    // Pedido: x,y de tela; ou rx,ry relativos à moldura de "janela" (captura de janela).
    static POINT PontoDoPedido(Dictionary<string, object> op, string px, string py, string prx, string pry, IntPtr janela, out string subiu) {
        subiu = null;
        POINT p;
        if (janela != IntPtr.Zero) {
            if (IsIconic(janela)) { ShowWindow(janela, 4); Thread.Sleep(200); } // SW_SHOWNOACTIVATE
            var r = Moldura(janela);
            p = new POINT { X = (int)Math.Round(r.Left + Num(op, prx)), Y = (int)Math.Round(r.Top + Num(op, pry)) };
            if (p.X < r.Left || p.X >= r.Right || p.Y < r.Top || p.Y >= r.Bottom)
                throw new Exception("fora_da_janela: o ponto (" + Num(op, prx) + "," + Num(op, pry) + ") fica fora da janela; nada foi enviado");
            var ponto = p;
            subiu = Trazer(janela, false, () => MesmoProcesso(RaizNoPonto(ponto.X, ponto.Y), janela));
            if (subiu == null) {
                var porCima = Janela(RaizNoPonto(p.X, p.Y));
                throw new Exception("janela_coberta: o ponto está coberto por " + (porCima == null ? "outra janela" : porCima["processo"] + " (\"" + porCima["titulo"] + "\")") + " e o Windows não deixou trazer " + NomeDoProcesso(PidDe(janela)) + " para a frente; nada foi enviado. Faça uma captura da tela inteira e clique numa parte visível dela");
            }
        } else {
            p = new POINT { X = (int)Math.Round(Num(op, px)), Y = (int)Math.Round(Num(op, py)) };
        }
        if (!DentroDeAlgumMonitor(p)) throw new Exception("fora_da_tela: (" + p.X + "," + p.Y + ") não está em nenhum monitor; nada foi enviado");
        return p;
    }

    static bool DentroDeAlgumMonitor(POINT p) {
        foreach (var m in Monitores()) {
            int x = (int)m["x"], y = (int)m["y"], w = (int)m["width"], h = (int)m["height"];
            if (p.X >= x && p.X < x + w && p.Y >= y && p.Y < y + h) return true;
        }
        return false;
    }

    // ---- Entrada ---------------------------------------------------------------------------------------------------
    static INPUT Mouse(uint flags, uint data = 0) { return new INPUT { type = INPUT_MOUSE, u = new INPUTUNION { mi = new MOUSEINPUT { dwFlags = flags, mouseData = data } } }; }
    static INPUT Tecla(ushort vk, bool solta) {
        uint f = solta ? KEYUP : 0;
        if (Estendida(vk)) f |= EXTENDED;
        return new INPUT { type = INPUT_KEYBOARD, u = new INPUTUNION { ki = new KEYBDINPUT { wVk = vk, dwFlags = f } } };
    }
    static INPUT Unicode(char c, bool solta) { return new INPUT { type = INPUT_KEYBOARD, u = new INPUTUNION { ki = new KEYBDINPUT { wScan = c, dwFlags = UNICODE | (solta ? KEYUP : 0) } } }; }
    static bool Estendida(ushort vk) { return (vk >= 0x21 && vk <= 0x28) || vk == 0x2D || vk == 0x2E || vk == 0x5B || vk == 0x5C || vk == 0x5D || vk == 0x6F || vk == 0x90; }

    static void Enviar(List<INPUT> lista) {
        if (lista.Count == 0) return;
        var arr = lista.ToArray();
        var n = SendInput((uint)arr.Length, arr, Marshal.SizeOf(typeof(INPUT)));
        if (n != arr.Length) throw new Exception("SendInput entregou " + n + " de " + arr.Length + " eventos (o Windows bloqueou: tela de bloqueio, UAC ou app como administrador); confira a tela antes de repetir");
    }

    static void LevarCursor(int x, int y) {
        MoverPara(x, y);
        Thread.Sleep(40);
    }

    // Why: o Chromium e outros só atualizam o hover com um evento de movimento de verdade, não só com SetCursorPos.
    // E o evento precisa carregar a coordenada: um movimento relativo de 0,0 é descartado pelo Paint novo (entrada
    // por ponteiro), que então via apertar e soltar no mesmo ponto e não desenhava nada no arrasto. Vai um movimento
    // absoluto na área de trabalho virtual e, depois, SetCursorPos acerta o arredondamento da normalização.
    static void MoverPara(int x, int y) {
        int vx = GetSystemMetrics(76), vy = GetSystemMetrics(77), vw = GetSystemMetrics(78), vh = GetSystemMetrics(79);
        var mov = Mouse(MOVE | ABSOLUTE | VIRTUALDESK);
        mov.u.mi.dx = (int)Math.Round((x - vx) * 65535.0 / Math.Max(1, vw - 1));
        mov.u.mi.dy = (int)Math.Round((y - vy) * 65535.0 / Math.Max(1, vh - 1));
        Enviar(new List<INPUT> { mov });
        SetCursorPos(x, y);
    }

    static ushort[] Modificadores(string spec) {
        var r = new List<ushort>();
        if (string.IsNullOrWhiteSpace(spec)) return r.ToArray();
        foreach (var parte in spec.Split('+')) {
            var p = parte.Trim().ToLowerInvariant().Replace(" ", "").Replace("_", "").Replace("-", "");
            if (p.Length == 0) continue;
            var vk = VkDoModificador(p);
            if (vk == 0) throw new Exception("modificador desconhecido: " + parte.Trim());
            r.Add(vk);
        }
        return r.ToArray();
    }

    static ushort VkDoModificador(string p) {
        switch (p) {
            case "ctrl": case "control": case "cmdorctrl": case "commandorcontrol": return 0x11;
            case "alt": case "option": case "menu": case "altgr": return 0x12;
            case "shift": return 0x10;
            case "win": case "windows": case "lwin": case "rwin": case "meta": case "super": case "cmd": case "command": return 0x5B;
            default: return 0;
        }
    }

    static Dictionary<string, object> Resultado(string acao, POINT? ponto, Dictionary<string, object> alvo, string subiu) {
        Thread.Sleep(120);
        var d = Ok("acao", acao, "frente", Janela(Raiz(GetForegroundWindow())));
        if (ponto.HasValue) { d["x"] = ponto.Value.X; d["y"] = ponto.Value.Y; }
        if (alvo != null) d["alvo"] = alvo;
        if (subiu != null) d["subiu"] = subiu;
        return d;
    }

    static Dictionary<string, object> Clicar(Dictionary<string, object> op) {
        var janela = JanelaDoPedido(op, "janela");
        string subiu; var p = PontoDoPedido(op, "x", "y", "rx", "ry", janela, out subiu);
        var alvo = RaizNoPonto(p.X, p.Y);
        ConferirAlvo(alvo, "no ponto (" + p.X + "," + p.Y + ")");
        var info = Janela(alvo); // antes da entrada: o clique pode fechar a janela
        var botao = (Texto(op, "botao") ?? "left").ToLowerInvariant();
        uint down, up;
        switch (botao) {
            case "left": down = LDOWN; up = LUP; break;
            case "right": down = RDOWN; up = RUP; break;
            case "middle": down = MDOWN; up = MUP; break;
            default: throw new Exception("botão desconhecido: " + botao);
        }
        var cliques = (int)Num(op, "cliques", 1);
        if (cliques < 1 || cliques > 3) throw new Exception("cliques precisa ser 1, 2 ou 3");
        var mods = Modificadores(Texto(op, "modificadores"));
        LevarCursor(p.X, p.Y);
        var lista = new List<INPUT>();
        foreach (var m in mods) lista.Add(Tecla(m, false));
        for (int i = 0; i < cliques; i++) { lista.Add(Mouse(down)); lista.Add(Mouse(up)); }
        for (int i = mods.Length - 1; i >= 0; i--) lista.Add(Tecla(mods[i], true));
        try { Enviar(lista); }
        catch { var solta = new List<INPUT> { Mouse(up) }; for (int i = mods.Length - 1; i >= 0; i--) solta.Add(Tecla(mods[i], true)); try { Enviar(solta); } catch {} throw; }
        return Resultado("clique", p, info, subiu);
    }

    static Dictionary<string, object> Mover(Dictionary<string, object> op) {
        var janela = JanelaDoPedido(op, "janela");
        string subiu; var p = PontoDoPedido(op, "x", "y", "rx", "ry", janela, out subiu);
        var alvo = RaizNoPonto(p.X, p.Y);
        ConferirAlvo(alvo, "no ponto (" + p.X + "," + p.Y + ")");
        var info = Janela(alvo); // antes da entrada: o clique pode fechar a janela
        LevarCursor(p.X, p.Y);
        return Resultado("mover", p, info, subiu);
    }

    static Dictionary<string, object> Arrastar(Dictionary<string, object> op) {
        var janela = JanelaDoPedido(op, "janela");
        string subiu; var de = PontoDoPedido(op, "x", "y", "rx", "ry", janela, out subiu);
        string ignora; var para = PontoDoPedido(op, "x2", "y2", "rx2", "ry2", janela, out ignora);
        var alvo = RaizNoPonto(de.X, de.Y);
        ConferirAlvo(alvo, "no ponto de partida (" + de.X + "," + de.Y + ")");
        var info = Janela(alvo); // antes da entrada: o clique pode fechar a janela
        ConferirAlvo(RaizNoPonto(para.X, para.Y), "no ponto de chegada (" + para.X + "," + para.Y + ")");
        LevarCursor(de.X, de.Y);
        Enviar(new List<INPUT> { Mouse(LDOWN) });
        try {
            Thread.Sleep(60);
            const int passos = 16;
            for (int i = 1; i <= passos; i++) {
                MoverPara(de.X + (para.X - de.X) * i / passos, de.Y + (para.Y - de.Y) * i / passos);
                Thread.Sleep(15);
            }
            Thread.Sleep(60);
        } finally {
            Enviar(new List<INPUT> { Mouse(LUP) });
        }
        var d = Resultado("arrasto", de, info, subiu);
        d["x2"] = para.X; d["y2"] = para.Y;
        return d;
    }

    static Dictionary<string, object> Rolar(Dictionary<string, object> op) {
        var janela = JanelaDoPedido(op, "janela");
        string subiu; var p = PontoDoPedido(op, "x", "y", "rx", "ry", janela, out subiu);
        var alvo = RaizNoPonto(p.X, p.Y);
        ConferirAlvo(alvo, "no ponto (" + p.X + "," + p.Y + ")");
        var info = Janela(alvo); // antes da entrada: o clique pode fechar a janela
        var direcao = (Texto(op, "direcao") ?? "down").ToLowerInvariant();
        var n = (int)Num(op, "quantidade", 3);
        if (n < 1 || n > 50) throw new Exception("quantidade precisa ficar entre 1 e 50");
        uint flag; int delta;
        switch (direcao) {
            case "up": flag = WHEEL; delta = 120; break;
            case "down": flag = WHEEL; delta = -120; break;
            case "right": flag = HWHEEL; delta = 120; break;
            case "left": flag = HWHEEL; delta = -120; break;
            default: throw new Exception("direção desconhecida: " + direcao);
        }
        LevarCursor(p.X, p.Y);
        for (int i = 0; i < n; i++) { Enviar(new List<INPUT> { Mouse(flag, unchecked((uint)delta)) }); Thread.Sleep(30); }
        return Resultado("rolagem", p, info, subiu);
    }

    // Teclado: vai para a janela da frente, então ela precisa ser a janela alvo (ou do mesmo processo, como um diálogo).
    static IntPtr FocoNoAlvo(Dictionary<string, object> op, out string subiu) {
        var alvo = JanelaDoPedido(op, "janela");
        if (alvo == IntPtr.Zero) throw new Exception("sem_alvo: o teclado precisa de uma janela alvo; clique no campo antes (screen_click) ou passe window_id; nada foi enviado");
        alvo = Raiz(alvo);
        ConferirAlvo(alvo, "na janela alvo");
        subiu = Trazer(alvo, true, () => MesmoProcesso(Raiz(GetForegroundWindow()), alvo));
        if (subiu == null) {
            var frente = Janela(Raiz(GetForegroundWindow()));
            throw new Exception("window_not_focused: a janela da frente é " + (frente == null ? "nenhuma" : frente["processo"] + " (\"" + frente["titulo"] + "\")") + " e o Windows não deixou trazer " + NomeDoProcesso(PidDe(alvo)) + "; nada foi enviado. Clique no campo com screen_click (o clique traz a janela) e tente de novo");
        }
        ConferirAlvo(Raiz(GetForegroundWindow()), "na frente");
        return alvo;
    }

    static void AindaNaFrente(IntPtr alvo) {
        if (!MesmoProcesso(Raiz(GetForegroundWindow()), alvo))
            throw new Exception("window_not_focused: a janela alvo perdeu o foco no meio da digitação; parte do texto pode ter sido enviada, confira antes de repetir");
    }

    static Dictionary<string, object> Digitar(Dictionary<string, object> op) {
        string subiu; var alvo = FocoNoAlvo(op, out subiu);
        var info = Janela(alvo);
        var texto = Texto(op, "texto") ?? "";
        var modo = (Texto(op, "modo") ?? "colar").ToLowerInvariant();
        if (modo == "colar") return Colar(alvo, info, subiu, texto, (int)Num(op, "esperaRestaurarMs", 400));
        if (modo != "teclas") throw new Exception("modo desconhecido: " + modo + " (use colar ou teclas)");
        var intervalo = (int)Num(op, "intervaloMs", 12);
        // Why: num lote único de KEYEVENTF_UNICODE, o Bloco de Notas do Windows 11 repetiu o último caractere no lugar
        // dos outros (teste de 09/12/2026). Um caractere por SendInput, com pausa curta, chega certo.
        int enviados = 0;
        for (int i = 0; i < texto.Length; i++) {
            var c = texto[i];
            if (c == '\r') continue;
            if (enviados % 20 == 0) AindaNaFrente(alvo);
            if (c == '\n') Enviar(new List<INPUT> { Tecla(0x0D, false), Tecla(0x0D, true) });
            else if (c == '\t') Enviar(new List<INPUT> { Tecla(0x09, false), Tecla(0x09, true) });
            else if (char.IsHighSurrogate(c) && i + 1 < texto.Length) {
                var baixo = texto[++i];
                Enviar(new List<INPUT> { Unicode(c, false), Unicode(c, true), Unicode(baixo, false), Unicode(baixo, true) });
            }
            else Enviar(new List<INPUT> { Unicode(c, false), Unicode(c, true) });
            enviados++;
            if (intervalo > 0) Thread.Sleep(intervalo);
        }
        var d = Resultado("digitar", null, info, subiu);
        d["caracteres"] = texto.Length;
        d["modo"] = "teclas";
        return d;
    }

    // ---- Colar pela área de transferência ---------------------------------------------------------------------------
    // Why: a digitação por KEYEVENTF_UNICODE trocou caracteres no Bloco de Notas do Windows 11 (teste de 09/12/2026);
    // colar entrega o texto inteiro de uma vez, com acentos e pontuação, em qualquer layout de teclado.

    // A área de transferência do WinForms exige thread STA; cada operação roda numa thread própria com prazo.
    static T EmSta<T>(Func<T> f) {
        T r = default(T); Exception erro = null;
        var t = new Thread(() => { try { r = f(); } catch (Exception e) { erro = e; } });
        t.SetApartmentState(ApartmentState.STA); t.IsBackground = true; t.Start();
        if (!t.Join(5000)) throw new Exception("a área de transferência não respondeu em 5 s; nada foi colado");
        if (erro != null) throw erro;
        return r;
    }

    // Cópia formato por formato: o IDataObject de GetDataObject é vivo e passaria a mostrar o conteúdo novo.
    static System.Windows.Forms.DataObject CopiaDaArea(List<string> perdidos) {
        var atual = System.Windows.Forms.Clipboard.GetDataObject();
        if (atual == null) return null;
        var formatos = atual.GetFormats(false);
        if (formatos == null || formatos.Length == 0) return null;
        var copia = new System.Windows.Forms.DataObject();
        foreach (var f in formatos) {
            try {
                var dado = atual.GetData(f, false);
                if (dado == null) { perdidos.Add(f); continue; }
                var fluxo = dado as Stream;
                if (fluxo != null) {
                    var mem = new MemoryStream();
                    if (fluxo.CanSeek) fluxo.Position = 0;
                    fluxo.CopyTo(mem); mem.Position = 0; dado = mem;
                }
                copia.SetData(f, false, dado);
            } catch { perdidos.Add(f); }
        }
        return copia;
    }

    static MemoryStream Dword(int v) { return new MemoryStream(BitConverter.GetBytes(v)); }

    static Dictionary<string, object> Colar(IntPtr alvo, Dictionary<string, object> info, string subiu, string texto, int esperaRestaurar) {
        if (texto.Length == 0) throw new Exception("texto vazio; nada foi colado");
        var perdidos = new List<string>();
        var anterior = EmSta(() => CopiaDaArea(perdidos));
        EmSta(() => {
            var novo = new System.Windows.Forms.DataObject();
            novo.SetData(System.Windows.Forms.DataFormats.UnicodeText, false, texto);
            // Fora do histórico (Win+V) e da sincronização na nuvem: o texto é do agente, não da pessoa.
            novo.SetData("CanIncludeInClipboardHistory", false, Dword(0));
            novo.SetData("CanUploadToCloudClipboard", false, Dword(0));
            System.Windows.Forms.Clipboard.SetDataObject(novo, true, 10, 50);
            return true;
        });
        string erroRestaurar = null;
        try {
            AindaNaFrente(alvo);
            Enviar(new List<INPUT> { Tecla(0x11, false), Tecla(0x56, false), Tecla(0x56, true), Tecla(0x11, true) });
            // Why: o app lê a área de transferência ao tratar o Ctrl+V, depois que o SendInput volta; restaurar cedo colaria o conteúdo antigo.
            Thread.Sleep(Math.Max(100, esperaRestaurar));
        } finally {
            try {
                EmSta(() => {
                    if (anterior != null) System.Windows.Forms.Clipboard.SetDataObject(anterior, true, 10, 50);
                    else System.Windows.Forms.Clipboard.Clear();
                    return true;
                });
            } catch (Exception e) { erroRestaurar = e.Message; }
        }
        var d = Resultado("colar", null, info, subiu);
        d["caracteres"] = texto.Length;
        d["modo"] = "colar";
        d["areaAnterior"] = anterior == null ? "vazia (limpa de novo)" : (erroRestaurar == null ? "restaurada" : "não restaurada: " + erroRestaurar);
        if (perdidos.Count > 0) d["formatosNaoRestaurados"] = perdidos;
        return d;
    }

    static ushort VkDaTecla(string nome) {
        var n = nome.ToLowerInvariant().Replace(" ", "").Replace("_", "").Replace("-", "");
        switch (n) {
            case "enter": case "return": return 0x0D;
            case "tab": return 0x09;
            case "esc": case "escape": return 0x1B;
            case "backspace": return 0x08;
            case "delete": case "del": return 0x2E;
            case "insert": case "ins": return 0x2D;
            case "space": case "spacebar": return 0x20;
            case "left": return 0x25; case "up": return 0x26; case "right": return 0x27; case "down": return 0x28;
            case "home": return 0x24; case "end": return 0x23;
            case "pageup": case "pgup": return 0x21; case "pagedown": case "pgdn": return 0x22;
            case "apps": case "contextmenu": return 0x5D;
        }
        if (n.Length >= 2 && n[0] == 'f') { int f; if (int.TryParse(n.Substring(1), out f) && f >= 1 && f <= 24) return (ushort)(0x70 + f - 1); }
        if (nome.Trim().Length == 1) {
            var s = VkKeyScan(nome.Trim()[0]);
            if (s != -1) return (ushort)(s & 0xFF);
        }
        throw new Exception("tecla desconhecida: " + nome);
    }

    static Dictionary<string, object> Teclas(Dictionary<string, object> op) {
        var spec = (Texto(op, "teclas") ?? "").Trim();
        if (spec.Length == 0) throw new Exception("falta teclas");
        var partes = new List<string>(spec == "+" ? new[] { "+" } : spec.Split('+'));
        if (partes.Count >= 3 && partes[partes.Count - 1].Trim() == "" && partes[partes.Count - 2].Trim() == "") { partes.RemoveRange(partes.Count - 2, 2); partes.Add("+"); }
        var mods = new List<ushort>(); ushort tecla = 0;
        foreach (var parte in partes) {
            var p = parte.Trim().ToLowerInvariant().Replace(" ", "").Replace("_", "").Replace("-", "");
            var m = VkDoModificador(p);
            if (m != 0) mods.Add(m);
            else if (tecla != 0) throw new Exception("mais de uma tecla em \"" + spec + "\"; use uma tecla com modificadores");
            else tecla = VkDaTecla(parte.Trim().Length == 0 ? "+" : parte.Trim());
        }
        if (tecla == 0 && mods.Count == 0) throw new Exception("nenhuma tecla em \"" + spec + "\"");
        var repetir = (int)Num(op, "repetir", 1);
        if (repetir < 1 || repetir > 50) throw new Exception("repetir precisa ficar entre 1 e 50");
        string subiu; var alvo = FocoNoAlvo(op, out subiu);
        var info = Janela(alvo);
        for (int i = 0; i < repetir; i++) {
            AindaNaFrente(alvo);
            var lista = new List<INPUT>();
            foreach (var m in mods) lista.Add(Tecla(m, false));
            if (tecla != 0) { lista.Add(Tecla(tecla, false)); lista.Add(Tecla(tecla, true)); }
            for (int j = mods.Count - 1; j >= 0; j--) lista.Add(Tecla(mods[j], true));
            Enviar(lista);
            if (repetir > 1) Thread.Sleep(30);
        }
        var d = Resultado("teclas", null, info, subiu);
        d["teclas"] = spec;
        return d;
    }

    // ---- Captura -------------------------------------------------------------------------------------------------
    static Bitmap CopiarDaTela(int x, int y, int w, int h) {
        var bmp = new Bitmap(w, h, PixelFormat.Format32bppRgb);
        var tela = GetDC(IntPtr.Zero);
        try {
            using (var g = Graphics.FromImage(bmp)) {
                var dc = g.GetHdc();
                try { if (!BitBlt(dc, 0, 0, w, h, tela, x, y, 0x00CC0020)) throw new Exception("BitBlt falhou ao copiar a tela"); }
                finally { g.ReleaseHdc(dc); }
            }
        } catch { bmp.Dispose(); throw; }
        finally { ReleaseDC(IntPtr.Zero, tela); }
        return bmp;
    }

    // PrintWindow com PW_RENDERFULLCONTENT pinta a janela mesmo coberta; roda numa thread com prazo, porque ele espera o app.
    static Bitmap PintarJanela(IntPtr h, RECT moldura, int prazoMs) {
        RECT inteira; GetWindowRect(h, out inteira);
        int w = inteira.Right - inteira.Left, hh = inteira.Bottom - inteira.Top;
        if (w <= 0 || hh <= 0) return null;
        Bitmap resultado = null; var trava = new object(); var abandonada = false;
        var t = new Thread(() => {
            try { SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch {}
            var bmp = new Bitmap(w, hh, PixelFormat.Format32bppRgb);
            bool ok;
            using (var g = Graphics.FromImage(bmp)) { var dc = g.GetHdc(); try { ok = PrintWindow(h, dc, 2); } finally { g.ReleaseHdc(dc); } }
            lock (trava) { if (ok && !abandonada) resultado = bmp; else bmp.Dispose(); }
        });
        t.IsBackground = true; t.Start();
        if (!t.Join(prazoMs)) { lock (trava) { abandonada = true; } return null; }
        if (resultado == null) return null;
        // Recorta a borda invisível para casar com a moldura do DWM.
        int ox = moldura.Left - inteira.Left, oy = moldura.Top - inteira.Top, mw = moldura.Right - moldura.Left, mh = moldura.Bottom - moldura.Top;
        if (ox == 0 && oy == 0 && mw == w && mh == hh) return resultado;
        var corte = new Rectangle(Math.Max(0, ox), Math.Max(0, oy), Math.Min(mw, w - Math.Max(0, ox)), Math.Min(mh, hh - Math.Max(0, oy)));
        try { return resultado.Clone(corte, PixelFormat.Format32bppRgb); } finally { resultado.Dispose(); }
    }

    static bool CorUnica(Bitmap b) {
        var dados = b.LockBits(new Rectangle(0, 0, b.Width, b.Height), ImageLockMode.ReadOnly, PixelFormat.Format32bppRgb);
        try {
            var linha = new int[b.Width]; var primeira = Marshal.ReadInt32(dados.Scan0) & 0xFFFFFF;
            for (int y = 0; y < b.Height; y += 4) {
                Marshal.Copy(IntPtr.Add(dados.Scan0, y * dados.Stride), linha, 0, linha.Length);
                for (int x = 0; x < linha.Length; x += 4) if ((linha[x] & 0xFFFFFF) != primeira) return false;
            }
            return true;
        } finally { b.UnlockBits(dados); }
    }

    // Fração da moldura que aparece na tela (amostra de 12x12 pontos).
    static double FracaoVisivel(IntPtr h, RECT r) {
        int total = 0, visiveis = 0; var pid = PidDe(h);
        for (int i = 0; i < 12; i++) for (int j = 0; j < 12; j++) {
            var p = new POINT { X = r.Left + (int)((r.Right - r.Left) * (i + 0.5) / 12), Y = r.Top + (int)((r.Bottom - r.Top) * (j + 0.5) / 12) };
            total++;
            if (DentroDeAlgumMonitor(p) && PidDe(RaizNoPonto(p.X, p.Y)) == pid) visiveis++;
        }
        return total == 0 ? 0 : (double)visiveis / total;
    }

    static Dictionary<string, object> Capturar(Dictionary<string, object> op) {
        var monitores = Monitores();
        int x, y, w, h; IntPtr janela = IntPtr.Zero; string metodo = "tela"; double visivel = 1; Bitmap bmp = null;
        int maxLado = (int)Num(op, "maxLado", 1400), maxPixels = (int)Num(op, "maxPixels", 1150000), qualidade = (int)Num(op, "qualidade", 80);
        var regiao = Tem(op, "regiao") ? op["regiao"] as Dictionary<string, object> : null;
        if (Tem(op, "janela") || Tem(op, "app")) {
            janela = Tem(op, "janela") ? Raiz(JanelaDoPedido(op, "janela")) : AcharJanela(Texto(op, "app"));
            var proc = NomeDoProcesso(PidDe(janela)).ToLowerInvariant(); var tit = TituloDe(janela).ToLowerInvariant();
            foreach (var b in Bloqueados) if (proc.Contains(b) || tit.Contains(b)) throw new Exception("appBlocked(\"" + proc + "\")");
            if (IsIconic(janela)) throw new Exception("janela_minimizada: a janela está minimizada; capture a tela e clique nela na barra de tarefas");
            var r = Moldura(janela);
            x = r.Left; y = r.Top; w = r.Right - r.Left; h = r.Bottom - r.Top;
            visivel = FracaoVisivel(janela, r);
            if (visivel < 0.999) {
                bmp = PintarJanela(janela, r, (int)Num(op, "prazoMs", 3000));
                if (bmp != null && CorUnica(bmp)) { bmp.Dispose(); bmp = null; }
                if (bmp != null) metodo = "printwindow";
            }
        } else if (regiao != null) {
            x = (int)Math.Round(Num(regiao, "x")); y = (int)Math.Round(Num(regiao, "y"));
            w = (int)Math.Round(Num(regiao, "width")); h = (int)Math.Round(Num(regiao, "height"));
            if (w < 8 || h < 8) throw new Exception("região pequena demais");
        } else {
            var i = (int)Num(op, "monitor", 0);
            if (i < 0 || i >= monitores.Count) throw new Exception("monitor " + i + " não existe; há " + monitores.Count);
            var m = monitores[i];
            x = (int)m["x"]; y = (int)m["y"]; w = (int)m["width"]; h = (int)m["height"];
        }
        if (bmp == null) bmp = CopiarDaTela(x, y, w, h);
        try {
            double escala = Math.Min(1.0, Math.Min((double)maxLado / Math.Max(w, h), Math.Sqrt((double)maxPixels / ((double)w * h))));
            int iw = Math.Max(1, (int)Math.Round(w * escala)), ih = Math.Max(1, (int)Math.Round(h * escala));
            byte[] bytes;
            using (var saida = (iw == bmp.Width && ih == bmp.Height) ? null : new Bitmap(iw, ih, PixelFormat.Format24bppRgb)) {
                var final = (Image)bmp;
                if (saida != null) {
                    using (var g = Graphics.FromImage(saida)) {
                        g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBilinear;
                        g.PixelOffsetMode = System.Drawing.Drawing2D.PixelOffsetMode.HighQuality;
                        g.DrawImage(bmp, 0, 0, iw, ih);
                    }
                    final = saida;
                }
                var jpeg = Array.Find(ImageCodecInfo.GetImageEncoders(), c => c.MimeType == "image/jpeg");
                var parametros = new EncoderParameters(1); parametros.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, (long)Math.Max(30, Math.Min(95, qualidade)));
                using (var ms = new MemoryStream()) { final.Save(ms, jpeg, parametros); bytes = ms.ToArray(); }
            }
            var d = Ok("imagem", Convert.ToBase64String(bytes), "formato", "jpeg", "largura", iw, "altura", ih,
                "origemX", x, "origemY", y, "larguraTela", w, "alturaTela", h,
                "escalaX", (double)iw / w, "escalaY", (double)ih / h, "metodo", metodo, "monitores", monitores,
                "cursor", Cursor(), "frente", Janela(Raiz(GetForegroundWindow())));
            if (janela != IntPtr.Zero) { d["janela"] = Janela(janela); d["visivel"] = Math.Round(visivel, 2); }
            return d;
        } finally { bmp.Dispose(); }
    }

    static Dictionary<string, object> Cursor() { POINT p; GetCursorPos(out p); return new Dictionary<string, object> { { "x", p.X }, { "y", p.Y } }; }

    public static string Protegidos() { return string.Join(", ", protegidosDescricao); }
}
"@

[HoudiniTela]::Iniciar([string]$env:HOUDINI_COMPUTER_APP_EXE)

if (-not $Serve) {
    [Console]::Out.WriteLine('{"ok":false,"error":"tela.ps1 só roda com -Serve"}')
    exit 1
}

[Console]::Out.WriteLine('{"ready":true}')
[Console]::Out.Flush()
while ($true) {
    $linha = [Console]::In.ReadLine()
    if ($null -eq $linha) { break }
    if ([string]::IsNullOrWhiteSpace($linha)) { continue }
    [Console]::Out.WriteLine([HoudiniTela]::Tratar($linha))
    [Console]::Out.Flush()
}
