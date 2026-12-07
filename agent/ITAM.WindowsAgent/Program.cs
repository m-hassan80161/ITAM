using ITAM.WindowsAgent;
using Microsoft.Extensions.Hosting;

var builder = Host.CreateApplicationBuilder(args);
builder.Services.AddWindowsService(options => options.ServiceName = "ITAM Windows Agent");
builder.Services.AddHttpClient("itam-agent").ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler
{
    AllowAutoRedirect = false,
});
builder.Services.AddSingleton<AgentConfiguration>();
builder.Services.AddSingleton<DeviceInventoryCollector>();
builder.Services.AddSingleton<SemaphoreSlim>(_ => new SemaphoreSlim(0, 1));
builder.Services.AddHostedService<AgentWorker>();
builder.Services.AddHostedService<AgentUpdateRequestListener>();
builder.Services.AddHostedService<AgentExitRequestListener>();
await builder.Build().RunAsync();
