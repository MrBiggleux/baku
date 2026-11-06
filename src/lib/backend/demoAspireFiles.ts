// Demo engine: a .NET Aspire AppHost in the Contoso.Shop solution (the Aspire panel): its
// project, its app model and its launch profile. Its run: demoAspire.ts. No import (demoData.ts
// reads it).

export const APP_HOST_PROJECT = 'src/Contoso.Shop.AppHost/Contoso.Shop.AppHost.csproj';

const APP_HOST_CSPROJ = `<Project Sdk="Aspire.AppHost.Sdk/9.5.1">

  <PropertyGroup>
    <OutputType>Exe</OutputType>
    <TargetFramework>net9.0</TargetFramework>
    <UserSecretsId>5b1e7c42-3f0a-4c55-9d8e-6a2f1c0b7e19</UserSecretsId>
  </PropertyGroup>

  <ItemGroup>
    <PackageReference Include="Aspire.Hosting.Redis" Version="9.5.1" />
    <PackageReference Include="Aspire.Hosting.SqlServer" Version="9.5.1" />
    <PackageReference Include="Aspire.Hosting.NodeJs" Version="9.5.1" />
  </ItemGroup>

  <ItemGroup>
    <ProjectReference Include="..\\Contoso.Shop.Api\\Contoso.Shop.Api.csproj" />
  </ItemGroup>

</Project>
`;

const APP_HOST_CS = `var builder = DistributedApplication.CreateBuilder(args);

// Cache of the product catalogue.
var cache = builder.AddRedis("cache")
    .WithRedisInsight();

// The shop's database, kept between runs.
var sql = builder.AddSqlServer("sql")
    .WithLifetime(ContainerLifetime.Persistent)
    .WithDataVolume();
var shopDb = sql.AddDatabase("shopdb");

var smtpPassword = builder.AddParameter("smtp-password", secret: true);
var mail = builder.AddContainer("mail", "maildev/maildev", "2.1.0")
    .WithHttpEndpoint(port: 1080, targetPort: 1080)
    .WithEnvironment("MAILDEV_INCOMING_PASS", smtpPassword);

var api = builder.AddProject<Projects.Contoso_Shop_Api>("api")
    .WithReference(shopDb)
    .WaitFor(shopDb)
    .WithReference(cache)
    .WithReference(mail)
    .WithReplicas(2);

builder.AddNpmApp("web", "../shop-web", "start")
    .WithReference(api)
    .WaitFor(api)
    .WithHttpEndpoint(port: 4200, env: "PORT")
    .WithExternalHttpEndpoints();

builder.Build().Run();
`;

const APP_HOST_LAUNCH = `{
  "$schema": "https://json.schemastore.org/launchsettings.json",
  "profiles": {
    "https": {
      "commandName": "Project",
      "dotnetRunMessages": true,
      "launchBrowser": false,
      "applicationUrl": "https://localhost:17037;http://localhost:15094",
      "environmentVariables": {
        "ASPNETCORE_ENVIRONMENT": "Development",
        "DOTNET_ENVIRONMENT": "Development",
        "ASPIRE_DASHBOARD_OTLP_ENDPOINT_URL": "https://localhost:21180",
        "ASPIRE_RESOURCE_SERVICE_ENDPOINT_URL": "https://localhost:22016"
      }
    }
  }
}
`;

/** Files of the AppHost (added to Contoso.Shop's). */
export const DEMO_ASPIRE_FILES = [
  APP_HOST_PROJECT,
  'src/Contoso.Shop.AppHost/AppHost.cs',
  'src/Contoso.Shop.AppHost/Properties/launchSettings.json',
  'src/Contoso.Shop.AppHost/appsettings.json',
];

export const DEMO_ASPIRE_CONTENTS: Record<string, string> = {
  [APP_HOST_PROJECT]: APP_HOST_CSPROJ,
  'src/Contoso.Shop.AppHost/AppHost.cs': APP_HOST_CS,
  'src/Contoso.Shop.AppHost/Properties/launchSettings.json': APP_HOST_LAUNCH,
  'src/Contoso.Shop.AppHost/appsettings.json':
    '{\n  "Logging": {\n    "LogLevel": {\n      "Default": "Information",\n      "Aspire.Hosting.Dcp": "Warning"\n    }\n  }\n}\n',
};
