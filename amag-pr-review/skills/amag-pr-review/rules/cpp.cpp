// Fixture for cpp.yml: "ruleid:" lines must match, "ok:" lines must not. opengrep scan --test rules/
#include <string>
#include <cstring>

bool FirmwareDownloadAdaptor::IsReaderImagePath(const std::string& fileName)
{
    // ruleid: path-prefix-only-folder-check
    return (fileName.rfind(READER_IMAGE_DIR, 0) == 0);
}

bool InFolder(const std::string& path)
{
    // ruleid: path-prefix-only-folder-check
    return path.starts_with("/data/resources/");
}

bool InUploads(const char* fileName)
{
    // ruleid: path-prefix-only-folder-check
    return strncmp(fileName, "uploads/", 8) == 0;
}

bool IsCommand(const std::string& line)
{
    // ok: path-prefix-only-folder-check
    return line.rfind("CMD ", 0) == 0;
}

bool ReaderFirmwareUpgrade::ReadImage(const std::string& fileName)
{
    const std::string dir = READER_IMAGE_DIR;
    // ok: path-prefix-only-folder-check
    const std::string name = (fileName.rfind(dir, 0) == 0) ? fileName.substr(dir.size()) : "";
    return !name.empty() && name.find('/') == std::string::npos && name != "." && name != "..";
}
