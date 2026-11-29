/**
 * KILN Fitness & Nutrition — Google Drive Auto-Folder Organizer (Google Apps Script)
 * วิธีใช้งาน:
 * 1. ไปที่ https://script.google.com แล้วกด New Project
 * 2. วางโค้ดนี้ทั้งหมดลงไป แล้วกด Save
 * 3. กด Deploy > New deployment > เลือกประเภทเป็น Web app
 *    - Execute as: Me (บัญชี Gmail ของคุณ)
 *    - Who has access: Anyone
 * 4. คัดลอก Web App URL มาใส่ในหน้า KILN Server Monitor (monitor.html)
 *
 * โครงสร้างโฟลเดอร์ที่จะถูกสร้างใน Google Drive ของคุณอัตโนมัติ:
 * KILN_Food_Ledger_Photos / <เพศ_ชื่อผู้ใช้> / <YYYY-MM> / <YYYY-MM-DD> / <รหัส_เวลา_ชื่อเมนู_แคลอรี.jpg>
 */

function getOrCreateSubFolder(parentFolder, subFolderName) {
  var iter = parentFolder.getFoldersByName(subFolderName);
  if (iter.hasNext()) {
    return iter.next();
  }
  return parentFolder.createFolder(subFolderName);
}

function getOrCreateRootFolder(rootFolderName) {
  var iter = DriveApp.getFoldersByName(rootFolderName);
  if (iter.hasNext()) {
    return iter.next();
  }
  return DriveApp.createFolder(rootFolderName);
}

function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents);

    var rootName = data.rootFolder || "KILN_Food_Ledger_Photos";
    var userFolderStr = data.userFolder || "Male_DefaultUser";
    var monthFolderStr = data.monthFolder || Utilities.formatDate(new Date(), "GMT+7", "yyyy-MM");
    var dateFolderStr = data.dateFolder || Utilities.formatDate(new Date(), "GMT+7", "yyyy-MM-dd");
    var fileName = data.fileName || (data.scanId + "_" + data.foodName + "_" + data.kcal + "kcal.jpg");

    // 1. สร้าง/เข้าถึงโฟลเดอร์ตามลำดับขั้น: Root -> User -> Month -> Date
    var rootFolder = getOrCreateRootFolder(rootName);
    var userFolder = getOrCreateSubFolder(rootFolder, userFolderStr);
    var monthFolder = getOrCreateSubFolder(userFolder, monthFolderStr);
    var dateFolder = getOrCreateSubFolder(monthFolder, dateFolderStr);

    var fullDrivePath = "/" + rootName + "/" + userFolderStr + "/" + monthFolderStr + "/" + dateFolderStr + "/" + fileName;

    // 2. บันทึกไฟล์รูปภาพลงในโฟลเดอร์วันที่ของลูกค้ารายนั้น
    var fileUrl = "";
    if (data.image && data.image.indexOf("base64,") !== -1) {
      var base64Data = data.image.split("base64,")[1];
      var contentType = data.image.substring(data.image.indexOf(":") + 1, data.image.indexOf(";")) || "image/jpeg";
      var blob = Utilities.newBlob(Utilities.base64Decode(base64Data), contentType, fileName);
      var file = dateFolder.createFile(blob);
      file.setDescription(
        "KILN Nutrition Log\n" +
        "User: " + userFolderStr + "\n" +
        "Menu: " + data.foodName + "\n" +
        "Calories: " + data.kcal + " kcal\n" +
        "Macros: " + data.macros
      );
      fileUrl = file.getUrl();
    }

    return ContentService.createTextOutput(JSON.stringify({
      ok: true,
      drivePath: fullDrivePath,
      fileUrl: fileUrl
    })).setMimeType(ContentService.MimeType.JSON);

  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({
      ok: false,
      error: err.toString()
    })).setMimeType(ContentService.MimeType.JSON);
  }
}
