param($Root,$Hours,$Names)
# sets creation, write, access AND change time (ctime), which utimes cannot do
Add-Type @"
using System;using System.IO;using System.Runtime.InteropServices;using Microsoft.Win32.SafeHandles;
public static class A{[StructLayout(LayoutKind.Sequential)]struct B{public long c,a,w,ch;public uint at;public uint pad;}
[DllImport("kernel32",CharSet=CharSet.Unicode,SetLastError=true)]static extern SafeFileHandle CreateFileW(string n,uint a,uint s,IntPtr p,uint d,uint f,IntPtr t);
[DllImport("kernel32",SetLastError=true)]static extern bool SetFileInformationByHandle(SafeFileHandle h,int c,ref B b,uint z);
public static void Set(string p,long t){using(var h=CreateFileW(p,0x100,7,IntPtr.Zero,3,0x02200000,IntPtr.Zero)){var b=new B{c=t,a=t,w=t,ch=t};if(h.IsInvalid||!SetFileInformationByHandle(h,0,ref b,40))throw new Exception(p+" "+Marshal.GetLastWin32Error());}}}
"@
$t=(Get-Date).AddHours(-[double]$Hours).ToFileTimeUtc()
foreach($n in $Names.Split('|')){$d=Join-Path $Root $n;foreach($x in 'app\Doro Pet.exe','app\resources','app',''){$p=Join-Path $d $x;if(Test-Path -LiteralPath $p){[A]::Set($p.TrimEnd('\'),$t)}}}
