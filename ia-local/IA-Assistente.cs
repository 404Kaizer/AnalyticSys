// Lançador da IA do Assistente: abre a janela do console e roda "node ponte-ia.mjs".
// Recompilar (na pasta ia-local):
//   C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /target:exe /out:IA-Assistente.exe IA-Assistente.cs
using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Text;

static class Lancador
{
    static int Main(string[] args)
    {
        Console.OutputEncoding = Encoding.UTF8; // a ponte escreve em UTF-8
        Console.Title = "IA do Assistente";
        string pasta = AppDomain.CurrentDomain.BaseDirectory;
        string ponte = Path.Combine(pasta, "ponte-ia.mjs");
        if (!File.Exists(ponte))
        {
            return Falha("Não encontrei o ponte-ia.mjs ao lado deste programa. Mantenha o .exe dentro da pasta ia-local.");
        }
        try
        {
            string extra = args.Length > 0 ? " " + string.Join(" ", args) : "";
            var info = new ProcessStartInfo("node", "\"" + ponte + "\"" + extra)
            {
                UseShellExecute = false, // herda esta janela: a ponte lê a senha e mostra o status aqui
                WorkingDirectory = pasta,
            };
            using (var p = Process.Start(info))
            {
                p.WaitForExit();
                Console.WriteLine();
                Console.WriteLine("A ponte da IA foi encerrada. Pressione qualquer tecla para fechar.");
                Console.ReadKey(true);
                return p.ExitCode;
            }
        }
        catch (Win32Exception)
        {
            return Falha("Não encontrei o Node.js neste PC. Instale em https://nodejs.org e abra este programa de novo.");
        }
    }

    static int Falha(string mensagem)
    {
        Console.WriteLine(mensagem);
        Console.WriteLine("Pressione qualquer tecla para fechar.");
        Console.ReadKey(true);
        return 1;
    }
}
