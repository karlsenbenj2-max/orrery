// SetIcon.exe <file.exe> <icon.ico>
// Replaces every icon inside a Windows executable with the images from an .ico file.
// build.js uses it so orrery-core.exe (built from node.exe) shows Orrery's icon instead of Node's.
// Compile from app/: csc -nologo -optimize -platform:x64 -out:bin/SetIcon.exe SetIcon.cs
using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;

static class SetIcon
{
    const uint LOAD_LIBRARY_AS_DATAFILE = 2;
    static readonly IntPtr RT_ICON = (IntPtr)3, RT_GROUP_ICON = (IntPtr)14;

    delegate bool EnumNameProc(IntPtr h, IntPtr type, IntPtr name, IntPtr p);
    delegate bool EnumLangProc(IntPtr h, IntPtr type, IntPtr name, ushort lang, IntPtr p);

    [DllImport("kernel32", SetLastError = true, CharSet = CharSet.Unicode)] static extern IntPtr LoadLibraryEx(string f, IntPtr r, uint flags);
    [DllImport("kernel32")] static extern bool FreeLibrary(IntPtr h);
    [DllImport("kernel32", CharSet = CharSet.Unicode)] static extern bool EnumResourceNames(IntPtr h, IntPtr type, EnumNameProc cb, IntPtr p);
    [DllImport("kernel32", CharSet = CharSet.Unicode)] static extern bool EnumResourceLanguages(IntPtr h, IntPtr type, IntPtr name, EnumLangProc cb, IntPtr p);
    [DllImport("kernel32", SetLastError = true, CharSet = CharSet.Unicode)] static extern IntPtr BeginUpdateResource(string f, bool deleteAll);
    [DllImport("kernel32", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool UpdateResource(IntPtr u, IntPtr type, IntPtr name, ushort lang, byte[] data, uint cb);
    [DllImport("kernel32", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool UpdateResource(IntPtr u, IntPtr type, string name, ushort lang, byte[] data, uint cb);
    [DllImport("kernel32", SetLastError = true)] static extern bool EndUpdateResource(IntPtr u, bool discard);

    class Res { public object Name; public ushort Lang; }

    static bool IsInt(IntPtr p) { return ((ulong)p.ToInt64() >> 16) == 0; }
    static object NameOf(IntPtr p) { return IsInt(p) ? (object)(int)p.ToInt64() : Marshal.PtrToStringUni(p); }

    static List<Res> List(IntPtr mod, IntPtr type)
    {
        var names = new List<object>();
        EnumResourceNames(mod, type, (h, t, n, p) => { names.Add(NameOf(n)); return true; }, IntPtr.Zero);
        var all = new List<Res>();
        foreach (var n in names)
        {
            var name = n;
            EnumLangProc cb = (h, t, nn, lang, p) => { all.Add(new Res { Name = name, Lang = lang }); return true; };
            if (n is int) EnumResourceLanguages(mod, type, (IntPtr)(int)n, cb, IntPtr.Zero);
            else { IntPtr s = Marshal.StringToHGlobalUni((string)n); EnumResourceLanguages(mod, type, s, cb, IntPtr.Zero); Marshal.FreeHGlobal(s); }
        }
        return all;
    }

    static void Put(IntPtr u, IntPtr type, object name, ushort lang, byte[] data)
    {
        bool ok = name is int ? UpdateResource(u, type, (IntPtr)(int)name, lang, data, data == null ? 0u : (uint)data.Length)
                              : UpdateResource(u, type, (string)name, lang, data, data == null ? 0u : (uint)data.Length);
        if (!ok) throw new Exception("UpdateResource failed: " + Marshal.GetLastWin32Error());
    }

    static int Main(string[] a)
    {
        if (a.Length != 2) { Console.Error.WriteLine("usage: SetIcon <file.exe> <icon.ico>"); return 2; }
        string exe = Path.GetFullPath(a[0]);
        byte[] ico = File.ReadAllBytes(a[1]);
        int count = BitConverter.ToUInt16(ico, 4);

        // existing icons and icon groups
        IntPtr mod = LoadLibraryEx(exe, IntPtr.Zero, LOAD_LIBRARY_AS_DATAFILE);
        if (mod == IntPtr.Zero) throw new Exception("cannot open " + exe + ": " + Marshal.GetLastWin32Error());
        List<Res> icons = List(mod, RT_ICON), groups = List(mod, RT_GROUP_ICON);
        FreeLibrary(mod);
        object groupName = groups.Count > 0 ? groups[0].Name : (object)1;
        ushort lang = groups.Count > 0 ? groups[0].Lang : (ushort)1033;

        IntPtr u = BeginUpdateResource(exe, false);
        if (u == IntPtr.Zero) throw new Exception("BeginUpdateResource failed: " + Marshal.GetLastWin32Error());
        foreach (var r in icons) Put(u, RT_ICON, r.Name, r.Lang, null);
        foreach (var r in groups) Put(u, RT_GROUP_ICON, r.Name, r.Lang, null);

        // new images (RT_ICON 1..n) and a group directory pointing at them
        var grp = new MemoryStream(); var w = new BinaryWriter(grp);
        w.Write((ushort)0); w.Write((ushort)1); w.Write((ushort)count);
        for (int i = 0; i < count; i++)
        {
            int e = 6 + 16 * i, size = BitConverter.ToInt32(ico, e + 8), off = BitConverter.ToInt32(ico, e + 12);
            byte[] img = new byte[size]; Buffer.BlockCopy(ico, off, img, 0, size);
            Put(u, RT_ICON, i + 1, lang, img);
            w.Write(ico, e, 12); // width, height, colours, reserved, planes, bit count, bytes in resource
            w.Write((ushort)(i + 1));
        }
        Put(u, RT_GROUP_ICON, groupName, lang, grp.ToArray());
        if (!EndUpdateResource(u, false)) throw new Exception("EndUpdateResource failed: " + Marshal.GetLastWin32Error());
        Console.WriteLine("Set " + count + " icon images in " + Path.GetFileName(exe) + " (replaced " + icons.Count + ")");
        return 0;
    }
}
