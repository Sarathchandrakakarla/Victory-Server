const express = require("express");
const cors = require("cors");
const mysql = require("mysql"); // Use mysql2 for better performance and features
const bcrypt = require("bcrypt"); // Use bcrypt directly
const axios = require("axios");
const moment = require("moment");
const puppeteer = require("puppeteer");
const path = require("path");
const FormDataModule = require("form-data");
require("dotenv").config();
const app = express();
const PORT = process.env.PORT || 3000;
const TokenFile = require("./token");
const fs = require("fs");
const { createLogger, format, transports } = require("winston");
const { combine, prettyPrint } = format;
const studentRoutes = require("./student.js");
const facultyRoutes = require("./faculty.js");
const logger = createLogger({
  /* format: combine(prettyPrint()), */
  transports: [new transports.File({ filename: "activity.log" })],
});
// Middleware
app.use(cors());
app.use(express.json());
// Create a MySQL connection pool
/* const pool = mysql.createPool({
  host: "68.178.145.230",
  user: "kakarla",
  password: "Kscr2004",
  database: "vtest1",
  connectionLimit: 50,
  waitForConnections: true,
  queueLimit: 0,
  acquireTimeout: 30000,
  connectTimeout: 10000,
}); */

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  connectionLimit: 50,
  waitForConnections: true,
  queueLimit: 0,
  acquireTimeout: 30000,
  connectTimeout: 10000,
});

const central_conn = mysql.createPool({
  host: "localhost",
  user: "root",
  password: "",
  database: "central",
  connectionLimit: 50,
  waitForConnections: true,
  queueLimit: 0,
  acquireTimeout: 30000,
  connectTimeout: 10000,
});

// Utility function to get a connection from the pool
const getConnection = (callback) => {
  pool.getConnection((err, connection) => {
    if (err) {
      console.error("Error getting connection from pool:", err);
      callback(err, null);
    } else {
      callback(null, connection);
    }
  });
};

const getCentralConnection = (callback) => {
  central_conn.getConnection((err, connection) => {
    if (err) {
      console.error("Error getting connection from central pool:", err);
      callback(err, null);
    } else {
      callback(null, connection);
    }
  });
};

app.use("/student", studentRoutes);
app.use("/faculty", facultyRoutes);

// Routes
app.get("/", (req, res) => {
  res.send("Welcome Sarath");
});

app.post("/get_variable", (req, res) => {
  try {
    const { Variable } = req.body;
    getConnection((err, connection) => {
      if (err)
        return res.json({
          success: false,
          message: "Database connection error",
        });

      if (!Variable) {
        return res.json({
          success: false,
          message: "Variable should not be empty",
        });
      }

      connection.query(
        "SELECT Variable_Name,Variable_Value FROM `variables` WHERE Variable_Name = ? AND Active_Flag = 'Y'",
        [Variable],
        (err, rows) => {
          if (err) {
            connection.release();
            return res.json({
              success: false,
              message: err,
            });
          }
          if (rows.length === 0) {
            connection.release();
            return res.json({
              success: false,
              message: "Variable Not Found or Inactive",
            });
          }
          connection.release();
          res.json({
            success: true,
            value: rows[0]["Variable_Value"],
          });
        },
      );
    });
  } catch (err) {
    res.json({ success: false, message: err.message });
  }
});

app.post("/logout", (req, res) => {
  try {
    const { Username, UserType, VersionCode, VersionName, AndroidVersion } =
      req.body;
    logger.info({
      label: "Authentication",
      message: {
        user: UserType,
        username: Username,
        task: "logged out",
        versioncode: VersionCode,
        versionname: VersionName,
        androidversion: AndroidVersion,
      },
      timestamp: new Date().toLocaleString(undefined, {
        timeZone: "Asia/Kolkata",
      }),
    });
    res.json({ success: true });
  } catch (err) {
    console.log(err);
  }
});

app.post("/video_gallery", (req, res) => {
  try {
    getConnection((err, connection) => {
      if (err)
        return res.json({
          success: false,
          message: "Database connection error",
        });
      connection.query("SELECT * FROM youtube", (err, rows) => {
        connection.release(); // Release the connection back to the pool

        if (err) {
          return res.json({ success: false, message: err.message });
        }
        function parseDate(dateString) {
          const [datePart, timePart] = dateString.split(" ");
          const [day, month, year] = datePart.split("-");
          const [hours, minutes, seconds] = timePart.split(":");
          return new Date(year, month - 1, day, hours, minutes, seconds); // months are 0-indexed
        }

        rows.sort((a, b) => {
          const dateA = parseDate(a.Published_Date);
          const dateB = parseDate(b.Published_Date);
          return dateB - dateA; // Sort from latest to oldest
        });
        res.json(rows);
      });
    });
  } catch (err) {
    logger.error({
      label: "/video_gallery",
      message: err,
      timestamp: new Date().toLocaleString(undefined, {
        timeZone: "Asia/Kolkata",
      }),
    });
  }
});

app.post("/getbranches", (req, res) => {
  try {
    getCentralConnection((err, connection) => {
      if (err)
        return res.json({
          success: false,
          message: "Central Database connection error",
        });

      connection.query(
        "SELECT school_code, display_name FROM school_master WHERE active_flag = 1 and parent_org = 'Victory' ORDER BY school_id",
        (err, rows) => {
          if (err) {
            connection.release();
            return res.json({
              success: false,
              message: err,
            });
          }
          if (rows.length === 0) {
            connection.release();
            return res.json({
              success: false,
              message: "No Branches Found",
            });
          }
          connection.release();
          res.json({
            success: true,
            data: rows,
          });
        },
      );
    });
  } catch (err) {
    res.json({ success: false, message: err.message });
  }
});

const getFullRBACForRole = (connection, roleId) => {
  return new Promise((resolve, reject) => {
    connection.query(
      "SELECT role_name, permission_version FROM roles WHERE role_id = ? AND active_flag = 1",
      [roleId],
      (err, roleRows) => {
        if (err) return reject(err);
        if (roleRows.length === 0)
          return reject(new Error("Role inactive or not found"));

        connection.query(
          `SELECT 
            m.menu_id,
            m.display_name,
            m.parent_flag,
            m.par_menu_id,
            m.route,
            m.icon,
            m.sequence_id,
            rm.can_view,
            rm.can_create,
            rm.can_update,
            rm.can_delete,
            rm.can_print,
            rm.can_export,
            rm.can_custom1,
            rm.can_custom2,
            rm.can_custom3,
            rm.can_custom4
          FROM role_menu_map rm
          JOIN menus m ON rm.menu_id = m.menu_id
          WHERE rm.role_id = ?
          AND m.platform_type = 'app'
          AND m.active_flag = 1
          ORDER BY m.sequence_id`,
          [roleId],
          (err, menuRows) => {
            if (err) return reject(err);

            // Build Tree
            const parents = [];
            const map = {};

            menuRows.forEach((row) => {
              row.children = [];
              map[row.menu_id] = row;
              if (row.par_menu_id === null) parents.push(row);
            });

            menuRows.forEach((row) => {
              if (row.par_menu_id !== null && map[row.par_menu_id]) {
                map[row.par_menu_id].children.push(row);
              }
            });

            resolve({
              role_name: roleRows[0].role_name,
              permission_version: roleRows[0].permission_version,
              menus: parents,
            });
          },
        );
      },
    );
  });
};

app.post("/rbac/get_permission_version", (req, res) => {
  try {
    const { Username, UserType } = req.body;

    if (!Username || !UserType) {
      return res.json({
        success: false,
        message: "Missing Username or UserType",
      });
    }

    getConnection((err, connection) => {
      if (err) {
        return res.json({
          success: false,
          message: "Database connection error",
        });
      }

      // 🔹 Decide table & column based on UserType
      let table = "";
      let idColumn = "";

      switch (UserType) {
        case "Admin":
          table = "admin";
          idColumn = "Admin_Id_No";
          break;
        case "Faculty":
          table = "faculty";
          idColumn = "Id_No";
          break;
        case "Student":
          table = "student";
          idColumn = "Id_No";
          break;
        default:
          connection.release();
          return res.json({
            success: false,
            force_logout: true,
            reason: "INVALID_USER_TYPE",
          });
      }

      // 🔹 Fetch Role
      connection.query(
        `SELECT Role FROM ${table} WHERE ${idColumn} = ?`,
        [Username],
        (err, rows) => {
          if (err || rows.length === 0) {
            connection.release();
            return res.json({
              success: false,
              force_logout: true,
              reason: "ACCOUNT_NOT_FOUND",
            });
          }

          /* // 🔐 Account inactive → force logout
          if (rows[0].active_flag !== 1) {
            connection.release();
            return res.json({
              success: false,
              force_logout: true,
              reason: "ACCOUNT_INACTIVE",
            });
          } */

          const roleId = rows[0].Role;

          // 🔹 Fetch Role Info
          connection.query(
            "SELECT role_name, permission_version, active_flag FROM roles WHERE role_id = ?",
            [roleId],
            (err, roleRows) => {
              connection.release();

              if (
                err ||
                roleRows.length === 0 ||
                roleRows[0].active_flag !== 1
              ) {
                return res.json({
                  success: false,
                  force_logout: true,
                  reason: "ROLE_INACTIVE",
                });
              }

              return res.json({
                success: true,
                Role_Id: roleId,
                Role_Name: roleRows[0].role_name,
                permission_version: roleRows[0].permission_version,
              });
            },
          );
        },
      );
    });
  } catch (err) {
    res.json({ success: false, message: err.message });
  }
});

app.post("/rbac/get_full_rbac", async (req, res) => {
  try {
    const { Username, UserType } = req.body;

    if (!Username || !UserType) {
      return res.json({
        success: false,
        message: "Missing Username or UserType",
      });
    }

    getConnection((err, connection) => {
      if (err) {
        return res.json({
          success: false,
          message: "Database connection error",
        });
      }

      let table = "";
      let idColumn = "";

      switch (UserType) {
        case "Admin":
          table = "admin";
          idColumn = "Admin_Id_No";
          break;
        case "Faculty":
          table = "faculty";
          idColumn = "Id_No";
          break;
        case "Student":
          table = "student";
          idColumn = "Id_No";
          break;
        default:
          connection.release();
          return res.json({
            success: false,
            force_logout: true,
            reason: "INVALID_USER_TYPE",
          });
      }

      connection.query(
        `SELECT Role FROM ${table} WHERE ${idColumn} = ?`,
        [Username],
        async (err, rows) => {
          if (err || rows.length === 0) {
            connection.release();
            return res.json({
              success: false,
              force_logout: true,
              reason: "ACCOUNT_NOT_FOUND",
            });
          }

          /* if (rows[0].active_flag !== 1) {
            connection.release();
            return res.json({
              success: false,
              force_logout: true,
              reason: "ACCOUNT_INACTIVE",
            });
          } */

          const roleId = rows[0].Role;

          try {
            const rbac = await getFullRBACForRole(connection, roleId);

            connection.release();

            const roleKey = UserType === "Faculty" ? "Role" : "Role_Name";

            return res.json({
              success: true,
              Role_Id: roleId,
              [roleKey]: rbac.role_name,
              permission_version: rbac.permission_version,
              menus: rbac.menus,
            });
          } catch (error) {
            connection.release();
            return res.json({
              success: false,
              force_logout: true,
              reason: "RBAC_FETCH_FAILED",
            });
          }
        },
      );
    });
  } catch (err) {
    res.json({ success: false, message: err.message });
  }
});

app.post("/admin_login", (req, res) => {
  try {
    let { Username, Password } = req.body;

    getConnection((err, connection) => {
      if (err)
        return res.json({
          success: false,
          message: "Database connection error",
        });

      connection.query(
        "SELECT * FROM admin WHERE Admin_Id_No = ?",
        [Username],
        async (err, rows) => {
          if (err || rows.length === 0) {
            connection.release();
            return res.json({
              success: false,
              message: "User Not Found",
            });
          }

          const admin = rows[0];

          bcrypt.compare(
            Password,
            admin.Admin_Hash.toString().replace("$2y$", "$2b$"),
            async (err, result) => {
              if (err || !result) {
                connection.release();
                return res.json({
                  success: false,
                  message: "Incorrect Password",
                });
              }

              try {
                const rbac = await getFullRBACForRole(connection, admin.Role);
                connection.release();

                res.json({
                  success: true,
                  data: {
                    Name: admin.Admin_Name,
                    Role_Id: admin.Role,
                    Role_Name: rbac.role_name,
                    permission_version: rbac.permission_version,
                    menus: rbac.menus,
                  },
                });
              } catch (error) {
                connection.release();
                res.json({ success: false, message: error.message });
              }
            },
          );
        },
      );
    });
  } catch (err) {
    res.json({ success: false, message: err.message });
  }
});

app.post("/faculty_login", async (req, res) => {
  try {
    let { Username, Password, VersionCode, VersionName, AndroidVersion } =
      req.body;

    getConnection((err, connection) => {
      if (err)
        return res.json({
          success: false,
          message: "Database connection error",
        });

      connection.query(
        "SELECT * FROM faculty WHERE Id_No = ?",
        [Username],
        async (err, rows) => {
          if (err) {
            connection.release();
            return res.json({ success: false, message: err.message });
          }

          if (rows.length === 0) {
            connection.release();
            return res.json({ success: false, message: "User Not Found" });
          }

          bcrypt.compare(
            Password,
            rows[0].Fac_Hash.toString().replace("$2y$", "$2b$"),
            async (err, result) => {
              if (err) {
                connection.release();
                return res.json({ success: false, message: err.message });
              }

              if (!result) {
                connection.release();
                return res.json({
                  success: false,
                  message: "Incorrect Password",
                });
              }

              try {
                const accessResponse = await axios.post(
                  "http://18.61.98.208:" + PORT + "/faculty/getaccessstatus",
                  { Id_No: Username },
                );

                if (!accessResponse.data.success) {
                  connection.release();
                  return res.json({
                    success: false,
                    message: accessResponse.data.message,
                  });
                }

                if (accessResponse.data.Status === "Disabled") {
                  connection.release();
                  return res.json({
                    success: false,
                    message:
                      "Your Login has been Disabled..Contact Admin Office",
                  });
                }
              } catch (apiError) {
                connection.release();
                return res.json({
                  success: false,
                  message: "Access validation service unavailable",
                });
              }

              logger.info({
                label: "Authentication",
                message: {
                  user: "Faculty",
                  username: Username,
                  task: "logged in",
                  versioncode: VersionCode,
                  versionname: VersionName,
                  androidversion: AndroidVersion,
                },
                timestamp: new Date().toLocaleString(undefined, {
                  timeZone: "Asia/Kolkata",
                }),
              });

              const roleId = rows[0].Role;

              // 🔹 Validate Role Active
              connection.query(
                "SELECT role_name, permission_version FROM roles WHERE role_id = ? AND active_flag = 1",
                [roleId],
                (err, roleRows) => {
                  if (err || roleRows.length === 0) {
                    connection.release();
                    return res.json({
                      success: false,
                      message: "Role inactive or not found",
                    });
                  }

                  // 🔹 Fetch App Menus
                  connection.query(
                    `SELECT 
                        m.menu_id,
                        m.display_name,
                        m.parent_flag,
                        m.par_menu_id,
                        m.route,
                        m.icon,
                        m.sequence_id,
                        rm.can_view,
                        rm.can_create,
                        rm.can_update,
                        rm.can_delete,
                        rm.can_print,
                        rm.can_export,
                        rm.can_custom1,
                        rm.can_custom2,
                        rm.can_custom3,
                        rm.can_custom4
                      FROM role_menu_map rm
                      JOIN menus m ON rm.menu_id = m.menu_id
                      WHERE rm.role_id = ?
                      AND m.platform_type = 'App'
                      AND m.active_flag = 1
                      ORDER BY m.sequence_id`,
                    [roleId],
                    (err, menuRows) => {
                      connection.release();

                      if (err) {
                        return res.json({
                          success: false,
                          message: err.message,
                        });
                      }

                      // 🔹 Build Menu Tree
                      const parents = [];
                      const map = {};

                      menuRows.forEach((row) => {
                        row.children = [];
                        map[row.menu_id] = row;

                        if (row.par_menu_id === null) {
                          parents.push(row);
                        }
                      });

                      menuRows.forEach((row) => {
                        if (row.par_menu_id !== null && map[row.par_menu_id]) {
                          map[row.par_menu_id].children.push(row);
                        }
                      });

                      res.json({
                        success: true,
                        data: {
                          Name: rows[0].Faculty_Name,
                          Role_Id: roleId,
                          Role: roleRows[0].role_name,
                          permission_version: roleRows[0].permission_version,
                          menus: parents,
                        },
                        message: "",
                      });
                    },
                  );
                },
              );
            },
          );
        },
      );
    });
  } catch (err) {
    logger.error({
      label: "/faculty_login",
      message: err,
      timestamp: new Date().toLocaleString(undefined, {
        timeZone: "Asia/Kolkata",
      }),
    });
    res.json({ success: false, message: "Server error" });
  }
});

app.post("/student_login", (req, res) => {
  try {
    let { Username, Password, VersionCode, VersionName, AndroidVersion } =
      req.body;

    getConnection((err, connection) => {
      if (err)
        return res.json({
          success: false,
          message: "Database connection error",
        });

      connection.query(
        `SELECT smd.First_Name, s.*
         FROM student s
         JOIN student_master_data smd ON smd.Id_No = s.Id_No
         WHERE s.Id_No = ?`,
        [Username],
        (err, rows) => {
          if (err) {
            connection.release();
            return res.json({ success: false, message: err.message });
          }

          if (rows.length === 0) {
            connection.release();
            return res.json({ success: false, message: "User Not Found" });
          }

          bcrypt.compare(
            Password,
            rows[0].Stu_Hash.toString().replace("$2y$", "$2b$"),
            (err, result) => {
              if (err) {
                connection.release();
                return res.json({ success: false, message: err.message });
              }

              if (!result) {
                connection.release();
                return res.json({
                  success: false,
                  message: "Incorrect Password",
                });
              }

              // ✅ Student Status Check
              if (rows[0].Status === "Disabled") {
                connection.release();
                return res.json({
                  success: false,
                  message: "Your Login has been Disabled..Contact Admin Office",
                });
              }

              logger.info({
                label: "Authentication",
                message: {
                  user: "Student",
                  username: Username,
                  task: "logged in",
                  versioncode: VersionCode,
                  versionname: VersionName,
                  androidversion: AndroidVersion,
                },
                timestamp: new Date().toLocaleString(undefined, {
                  timeZone: "Asia/Kolkata",
                }),
              });

              const roleId = rows[0].Role;

              // 🔹 Validate Role Active
              connection.query(
                "SELECT role_name, permission_version FROM roles WHERE role_id = ? AND active_flag = 1",
                [roleId],
                (err, roleRows) => {
                  if (err || roleRows.length === 0) {
                    connection.release();
                    return res.json({
                      success: false,
                      message: "Role inactive or not found",
                    });
                  }

                  // 🔹 Fetch App Menus
                  connection.query(
                    `SELECT 
                        m.menu_id,
                        m.display_name,
                        m.parent_flag,
                        m.par_menu_id,
                        m.route,
                        m.icon,
                        m.sequence_id,
                        rm.can_view,
                        rm.can_create,
                        rm.can_update,
                        rm.can_delete,
                        rm.can_print,
                        rm.can_export,
                        rm.can_custom1,
                        rm.can_custom2,
                        rm.can_custom3,
                        rm.can_custom4
                     FROM role_menu_map rm
                     JOIN menus m ON rm.menu_id = m.menu_id
                     WHERE rm.role_id = ?
                     AND m.platform_type = 'app'
                     AND m.active_flag = 1
                     ORDER BY m.sequence_id`,
                    [roleId],
                    (err, menuRows) => {
                      connection.release();

                      if (err) {
                        return res.json({
                          success: false,
                          message: err.message,
                        });
                      }

                      // 🔹 Build Menu Tree
                      const parents = [];
                      const map = {};

                      menuRows.forEach((row) => {
                        row.children = [];
                        map[row.menu_id] = row;

                        if (row.par_menu_id === null) {
                          parents.push(row);
                        }
                      });

                      menuRows.forEach((row) => {
                        if (row.par_menu_id !== null && map[row.par_menu_id]) {
                          map[row.par_menu_id].children.push(row);
                        }
                      });

                      res.json({
                        success: true,
                        data: {
                          Name: rows[0].First_Name,
                          Role_Id: roleId,
                          Role_Name: roleRows[0].role_name,
                          permission_version: roleRows[0].permission_version,
                          menus: parents,
                        },
                        message: "",
                      });
                    },
                  );
                },
              );
            },
          );
        },
      );
    });
  } catch (err) {
    logger.error({
      label: "/student_login",
      message: err,
      timestamp: new Date().toLocaleString(undefined, {
        timeZone: "Asia/Kolkata",
      }),
    });

    res.json({ success: false, message: "Server error" });
  }
});

app.post("/fetchexams", (req, res) => {
  try {
    const { Class } = req.body;
    getConnection((err, connection) => {
      if (err) {
        return res.json({ success: false, message: err });
      }
      connection.query(
        "SELECT * FROM `class_wise_examination` WHERE Class = ?",
        [Class],
        (err, rows) => {
          if (err) {
            return res.json({ success: false, message: err });
          }
          if (rows.length == 0) {
            return res.json({ success: true, data: ["No Exam Found"] });
          }
          return res.json({ success: true, data: rows.map((row) => row.Exam) });
        },
      );
    });
  } catch (err) {
    logger.error({
      label: "/fetchexams",
      message: err,
      timestamp: new Date().toLocaleString(undefined, {
        timeZone: "Asia/Kolkata",
      }),
    });
  }
});

app.post("/fetchsubjects", (req, res) => {
  try {
    const { Class } = req.body;
    getConnection((err, connection) => {
      if (err) {
        return res.json({ success: false, message: err });
      }
      connection.query(
        "SELECT DISTINCT Subjects FROM `class_wise_subjects` WHERE Class = ?",
        [Class],
        (err, rows) => {
          if (err) {
            return res.json({ success: false, message: err });
          }
          if (rows.length == 0) {
            return res.json({ success: true, data: ["No Subjects Found"] });
          }
          return res.json({
            success: true,
            data: rows.map((row) => row.Subjects),
          });
        },
      );
    });
  } catch (err) {
    logger.error({
      label: "/fetchsubjects",
      message: err,
      timestamp: new Date().toLocaleString(undefined, {
        timeZone: "Asia/Kolkata",
      }),
    });
  }
});

app.post("/gethomeworklogs", (req, res) => {
  try {
    const { Date, Class, Section, Subject } = req.body;
    getConnection((err, connection) => {
      if (err) {
        return res.json({ success: false, message: err });
      }
      connection.query(
        "SELECT smd.Id_No, smd.First_Name, CASE WHEN sh.Id_No IS NULL THEN 'Not Viewed Yet' ELSE 'Viewed' END AS View_Status, CASE WHEN sh.Id_No IS NULL THEN NULL ELSE sh.First_View END AS First_View, CASE WHEN sh.Id_No IS NULL THEN NULL ELSE sh.Latest_View END AS Latest_View, CASE WHEN sh.Id_No IS NULL THEN NULL ELSE sh.Response_Time END AS Response_Time FROM student_master_data smd LEFT JOIN student_homework sh ON smd.Id_No = sh.Id_No AND sh.Date = ? AND sh.Subject = ? WHERE smd.Stu_Class = ? AND smd.Stu_Section = ?",
        [Date, Subject, Class, Section],
        (er, rows) => {
          if (er) {
            return res.json({ success: false, message: er });
          }
          return res.json({ success: true, data: rows });
        },
      );
    });
  } catch (err) {
    logger.error({
      label: "/gethomeworklogs",
      message: err,
      timestamp: new Date().toLocaleString(undefined, {
        timeZone: "Asia/Kolkata",
      }),
    });
  }
});

app.post("/classwisemarks", (req, res) => {
  try {
    let { Class, Section, Exam, MarksType } = req.body;
    let Max;
    function getMarks(connection, id, name, cls, subjects, max_subjects) {
      return new Promise((resolve, reject) => {
        connection.query(
          "SELECT * FROM stu_marks WHERE Id_No = ? AND Exam = ?",
          [id, Exam],
          (err, rows) => {
            if (err) {
              reject(err);
            }
            let marks = { [id]: { Name: name, Class: cls, Subjects: {} } };
            let Max_Sum = 0;
            if (rows.length == 0) {
              subjects.forEach((subject) => {
                marks[id]["Subjects"][subject] = 0;
              });
              marks[id]["Total"] = 0;
              marks[id]["Percentage"] = "";
              marks[id]["Grade"] = "";
            } else {
              let sum = 0,
                max_sum = 0;
              max_subjects.forEach((sub_max) => {
                if (sub_max) max_sum += sub_max;
              });
              Max_Sum = max_sum;
              for (let i = 0; i < subjects.length; i++) {
                marks[id]["Subjects"][subjects[i]] = rows[0]["sub" + (i + 1)];
                try {
                  if (
                    marks[id]["Subjects"][subjects[i]] == "A" ||
                    marks[id]["Subjects"][subjects[i]] == null ||
                    marks[id]["Subjects"][subjects[i]] == ""
                  ) {
                    sum += 0;
                  } else {
                    sum += parseInt(marks[id]["Subjects"][subjects[i]]);
                  }
                } catch (err) {
                  sum = 0;
                }
                marks[id]["Total"] = sum;
                if (MarksType == "Normal") {
                  marks[id]["Percentage"] = parseFloat(
                    (sum / parseInt(max_sum)) * 100,
                  ).toFixed(2);
                  if (
                    marks[id]["Percentage"] >= 80 &&
                    marks[id]["Percentage"] <= 100
                  ) {
                    marks[id]["Grade"] = "Excellent";
                  } else if (
                    marks[id]["Percentage"] >= 70 &&
                    marks[id]["Percentage"] < 80
                  ) {
                    marks[id]["Grade"] = "Good";
                  } else if (
                    marks[id]["Percentage"] >= 60 &&
                    marks[id]["Percentage"] < 70
                  ) {
                    marks[id]["Grade"] = "Satisfactory";
                  } else if (
                    marks[id]["Percentage"] >= 50 &&
                    marks[id]["Percentage"] < 60
                  ) {
                    marks[id]["Grade"] = "Above Average";
                  } else if (
                    marks[id]["Percentage"] >= 35 &&
                    marks[id]["Percentage"] < 50
                  ) {
                    marks[id]["Grade"] = "Average";
                  } else if (
                    marks[id]["Percentage"] > 0 &&
                    marks[id]["Percentage"] < 35
                  ) {
                    marks[id]["Grade"] = "Below Average";
                  } else {
                    marks[id]["Grade"] = "";
                  }
                } else if (MarksType == "GPA") {
                  let sum = 0;
                  subjects.forEach((subject, index) => {
                    let mark =
                      (marks[id]["Subjects"][subject] / max_subjects[index]) *
                      100;
                    if (mark >= 91 && mark <= 100) {
                      sum += 10;
                    } else if (mark >= 81 && mark <= 90) {
                      sum += 9;
                    } else if (mark >= 71 && mark <= 80) {
                      sum += 8;
                    } else if (mark >= 61 && mark <= 70) {
                      sum += 7;
                    } else if (mark >= 51 && mark <= 60) {
                      sum += 6;
                    } else if (mark >= 41 && mark <= 50) {
                      sum += 5;
                    } else if (mark >= 35 && mark <= 40) {
                      sum += 4;
                    } else if (mark >= 0 && mark <= 34) {
                      sum += 3;
                    }
                  });
                  let avg = parseFloat(sum / subjects.length).toFixed(1),
                    grade;
                  if (avg == 10) {
                    grade = "A1";
                  } else if (avg >= 9 && avg < 10) {
                    grade = "A2";
                  } else if (avg >= 8 && avg < 9) {
                    grade = "B1";
                  } else if (avg >= 7 && avg < 8) {
                    grade = "B2";
                  } else if (avg >= 6 && avg < 7) {
                    grade = "C1";
                  } else if (avg >= 5 && avg < 6) {
                    grade = "C2";
                  } else if (avg >= 4 && avg < 5) {
                    grade = "D1";
                  } else if (avg >= 3 && avg < 4) {
                    grade = "D2";
                  } else if (avg >= 0 && avg < 3) {
                    grade = "E1";
                  }
                  marks[id]["GPA"] = avg;
                  marks[id]["Grade"] = grade;
                }
              }
            }
            resolve([marks, Max_Sum]);
          },
        );
      });
    }

    function checkData(data) {
      let dataexists = false;
      data.forEach((student_details) => {
        if (Object.values(student_details)[0].Total != 0) {
          dataexists = true;
        }
        if (dataexists) return;
      });
      return dataexists;
    }

    function sortMarks(data) {
      if (!checkData(data)) {
        return "Data Not Found";
      }
      let sortedData = data.sort((a, b) => {
        const totalA = Object.values(a)[0].Total;
        const totalB = Object.values(b)[0].Total;
        return totalB - totalA;
      });
      return ranking(sortedData);
    }

    function ranking(data) {
      let rank = 0;
      let lastTotal = null;
      data.forEach((item) => {
        const currentTotal = Object.values(item)[0].Total;
        if (currentTotal !== lastTotal) {
          rank = rank + 1;
        }
        Object.values(item)[0]["Rank"] = rank;

        lastTotal = currentTotal;
      });
      return data;
    }
    getConnection((err, connection) => {
      if (err) {
        return res.json({ success: false, message: err });
      }
      let query =
        "SELECT Id_No,First_Name,Stu_Section AS Section FROM `student_master_data` WHERE Stu_Class = '" +
        Class +
        "'";
      if (Section) query += " AND Stu_Section = '" + Section + "'";
      connection.query(query, (err, rows) => {
        if (err) return res.json({ success: false, message: err });
        if (rows.length == 0)
          return res.json({
            success: false,
            message: "Class and Section Not Available",
          });
        Promise.resolve(
          new Promise((resolve) => {
            connection.query(
              "SELECT Max_Marks FROM `class_wise_examination` WHERE Class = ? AND Exam = ?",
              [Class, Exam],
              (err, max_marks) => {
                if (err) return res.json({ success: false, message: err });
                if (max_marks.length != 0) {
                  Max = max_marks[0].Max_Marks;
                }
                resolve();
              },
            );
          }),
        ).then(() => {
          Promise.resolve(
            new Promise((resolve) => {
              connection.query(
                "SELECT * FROM `class_wise_subjects` WHERE Class = ? AND Exam = ?",
                [Class, Exam],
                (err, subjects) => {
                  if (err) return res.json({ success: false, message: err });
                  if (subjects.length == 0)
                    return res.json({
                      success: false,
                      message: "No Subjects Found for this Class and Exam",
                    });
                  resolve([
                    subjects.map((subject) => subject.Subjects),
                    subjects.map((subject) => subject.Max_Marks),
                  ]);
                },
              );
            }),
          ).then((subjects) => {
            let promises = [];
            rows.forEach((row) => {
              promises.push(
                getMarks(
                  connection,
                  row.Id_No,
                  row.First_Name,
                  Class + " " + row.Section,
                  subjects[0],
                  subjects[1],
                ),
              );
            });
            Promise.all(promises).then((val) => {
              let Max_Sum = val[0][1];
              let data = [];
              val.forEach((obj) => {
                data.push(obj[0]);
              });
              data = sortMarks(data);
              if (data == "Data Not Found") {
                return res.json({ success: false, message: "Data Not Found" });
              }
              return res.json({
                success: true,
                data: data,
                Subjects: subjects[0],
                Max_Sum: Max_Sum,
              });
            });
          });
        });
      });
    });
  } catch (err) {
    logger.error({
      label: "/classwisemarks",
      message: err,
      timestamp: new Date().toLocaleString(undefined, {
        timeZone: "Asia/Kolkata",
      }),
    });
  }
});

app.post("/gethomeworks", (req, res) => {
  try {
    const { Class, Section, Date } = req.body;
    getConnection((err, connection) => {
      if (err) {
        return res.json({ success: false, message: err });
      }
      axios
        .post("http://18.61.98.208:" + PORT + "/fetchsubjects", {
          Class: Class,
        })
        .then((val) => {
          if (!val.data.success) {
            return res.json({ success: false, message: val.data.message });
          }
          const subjects = val.data.data;
          if (subjects.length === 0) {
            return res.json({ success: false, message: "No Subjects Found" });
          }

          // Convert each subject into a promise for the database query
          const promises = subjects.map((subject) => {
            return new Promise((resolve, reject) => {
              connection.query(
                "SELECT * FROM `homework` WHERE Class = ? AND Section = ? AND Date = ? AND Subject = ?",
                [Class, Section, Date, subject],
                (err, rows) => {
                  if (err) {
                    reject(err);
                  } else if (rows.length === 0) {
                    resolve({ subject, data: [null, null] }); // No data found for subject
                  } else {
                    resolve({
                      subject,
                      data: [rows[0].Image, rows[0].Text],
                    });
                  }
                },
              );
            });
          });

          // Run all queries in parallel
          return Promise.all(promises);
        })
        .then((results) => {
          return res.json({ success: true, data: results });
        })
        .catch((err) => {
          return res.json({ success: false, message: err.message || err });
        });
    });
  } catch (err) {
    logger.error({
      label: "/gethomeworks",
      message: err,
      timestamp: new Date().toLocaleString(undefined, {
        timeZone: "Asia/Kolkata",
      }),
    });
  }
});

app.post("/homework/updatedatabase", (req, res) => {
  try {
    const { Class, Section, Date, Subject, imgCount, Text, New } = req.body;
    getConnection((err, connection) => {
      if (err) {
        return res.json({ success: false, message: err });
      }
      let img_text = "";
      if (imgCount == 0) {
        img_text = null;
      } else {
        for (let i = 1; i <= imgCount; i++) {
          img_text +=
            "../../Files/Homework/" +
            Class +
            " " +
            Section +
            "/" +
            Date +
            "/" +
            Subject +
            i +
            ".jpg"; //Date;
          if (i != imgCount) {
            img_text += ",";
          }
        }
      }
      if (New) {
        connection.query(
          "INSERT INTO `homework`(Class,Section,Date,Subject,Text,Image) VALUES(?,?,?,?,?,?)",
          [Class, Section, Date, Subject, Text != "" ? Text : null, img_text],
          (t, status) => {
            connection.release();
            if (status["affectedRows"] != 0)
              return res.json({
                success: true,
                message: "Database Updated Successfully",
              });
            return res.json({
              success: false,
              message: "Database Updation Failed",
            });
          },
        );
      } else {
        connection.query(
          "UPDATE `homework` SET Image = ?,Text = ? WHERE Class = ? AND Section = ? AND Date = ? AND Subject = ?",
          [img_text, Text != "" ? Text : null, Class, Section, Date, Subject],
          (t, status) => {
            connection.release();
            if (status["affectedRows"] != 0)
              return res.json({
                success: true,
                message: "Database Updated Successfully",
              });
            return res.json({
              success: false,
              message: "Database Updation Failed",
            });
          },
        );
      }
    });
  } catch (err) {
    logger.error({
      label: "/homework/updatedatabase",
      message: err,
      timestamp: new Date().toLocaleString(undefined, {
        timeZone: "Asia/Kolkata",
      }),
    });
  }
});

app.post("/deletehomework", (req, res) => {
  try {
    const { Class, Section, Date, Subject } = req.body;
    getConnection((err, connection) => {
      if (err) {
        return res.json({ success: false, message: err });
      }

      connection.query(
        "DELETE FROM `homework` WHERE Class = ? AND Section = ? AND Date = ? AND Subject = ?",
        [Class, Section, Date, Subject],
        (t, val) => {
          if (val["affectedRows"] != 0) {
            res.json({
              success: true,
              message: "Homework Deleted Successfully",
            });
          } else {
            res.json({
              success: false,
              message: "Homework Deletion Failed",
            });
          }
        },
      );
    });
  } catch (err) {
    logger.error({
      label: "/deletehomework",
      message: err,
      timestamp: new Date().toLocaleString(undefined, {
        timeZone: "Asia/Kolkata",
      }),
    });
  }
});

app.post("/getfacultyattendance", (req, res) => {
  try {
    let { Date } = req.body;

    getConnection(async (err, connection) => {
      if (err)
        return res.json({
          success: false,
          message: "Database connection error",
        });
      connection.query(
        "SELECT emd.Emp_Id, emd.Emp_First_Name, COALESCE(CASE WHEN ea.AM = 'A' THEN 'Absent' WHEN ea.AM = 'L' THEN 'Leave' WHEN ea.AM = 'P' THEN 'Present' WHEN ea.AM IS NULL THEN 'Not Punched' ELSE 'Not Punched' END, 'Not Punched') AS AM_Status, COALESCE(CASE WHEN ea.PM = 'A' THEN 'Absent' WHEN ea.PM = 'L' THEN 'Leave' WHEN ea.PM = 'P' THEN 'Present' WHEN ea.PM IS NULL THEN 'Not Punched' ELSE 'Not Punched' END, 'Not Punched') AS PM_Status, COALESCE(ea.AM_Punch_Time, '') AS AM_Punch_Time, COALESCE(ea.PM_Punch_Time, '') AS PM_Punch_Time FROM employee_master_data emd LEFT JOIN employee_attendance ea ON emd.Emp_Id = ea.Id_No AND ea.Date = ? WHERE emd.Status = 'Working' ORDER BY emd.Emp_Id",
        [Date],
        (err, rows) => {
          if (err) {
            return res.json({ success: false, message: err });
          }
          let filtered_rows = { AM: {}, PM: {}, Today: {} };
          filtered_rows["AM"]["Present"] = rows.filter(
            (emp) => emp.AM_Status == "Present",
          );

          filtered_rows["AM"]["Absent"] = rows.filter(
            (emp) => emp.AM_Status == "Absent",
          );

          filtered_rows["AM"]["Leave"] = rows.filter(
            (emp) => emp.AM_Status == "Leave",
          );

          filtered_rows["AM"]["Not Punched"] = rows.filter(
            (emp) => emp.AM_Status == "Not Punched",
          );

          filtered_rows["PM"]["Absent"] = rows.filter(
            (emp) => emp.PM_Status == "Absent",
          );

          filtered_rows["PM"]["Present"] = rows.filter(
            (emp) => emp.PM_Status == "Present",
          );

          filtered_rows["PM"]["Leave"] = rows.filter(
            (emp) => emp.PM_Status == "Leave",
          );

          filtered_rows["PM"]["Not Punched"] = rows.filter(
            (emp) => emp.PM_Status == "Not Punched",
          );

          // Categorize based on the given conditions

          filtered_rows["Today"]["Present"] = rows.filter((emp) => {
            return (
              emp.AM_Status === "Present" || emp.PM_Status === "Present" // Present in AM or PM
            );
          });

          filtered_rows["Today"]["Absent"] = rows.filter((emp) => {
            return (
              // Absent should only be categorized as Absent if neither is present or on leave
              (emp.AM_Status === "Absent" || emp.PM_Status === "Absent") &&
              !(emp.AM_Status === "Present" || emp.PM_Status === "Present") && // Not Present
              !(emp.AM_Status === "Leave" || emp.PM_Status === "Leave") // Not Leave
            );
          });

          filtered_rows["Today"]["Leave"] = rows.filter((emp) => {
            return (
              // Leave is categorized if either AM or PM is Leave, but the other shouldn't be Present
              (emp.AM_Status === "Leave" || emp.PM_Status === "Leave") &&
              !(emp.AM_Status === "Present" || emp.PM_Status === "Present") // Not Present in either AM or PM
            );
          });

          filtered_rows["Today"]["Not Punched"] = rows.filter((emp) => {
            return (
              emp.AM_Status === "Not Punched" && emp.PM_Status === "Not Punched"
            ); // Both AM and PM are Not Punched
          });

          return res.json({
            success: true,
            data: rows,
            filtered_data: filtered_rows,
          });
        },
      );
    });
  } catch (err) {
    logger.error({
      label: "/getfacultyattendance",
      message: err,
      timestamp: new Date().toLocaleString(undefined, {
        timeZone: "Asia/Kolkata",
      }),
    });
  }
});

app.post("/getstudentattendance", (req, res) => {
  try {
    let { Date } = req.body;
    getConnection((err, connection) => {
      if (err)
        return res.json({
          success: false,
          message: "Database connection error",
        });
      let submitted_classes = { AM: [], PM: [] };
      connection.query(
        "SELECT * FROM `class_attendance` WHERE Date = ?",
        [Date],
        (err, rows) => {
          if (err) {
            return res.json({ success: false, message: err });
          }
          submitted_classes["AM"] = rows
            .filter((row) => row["AM_Status"] == "Submitted")
            .map((row) => `${row["Class"]} ${row["Section"]}`);

          submitted_classes["PM"] = rows
            .filter((row) => row["PM_Status"] == "Submitted")
            .map((row) => `${row["Class"]} ${row["Section"]}`);
        },
      );
      connection.query(
        "SELECT smd.Id_No,smd.First_Name,smd.Stu_Class AS Class,smd.Stu_Section AS Section,COALESCE( CASE WHEN ad.AM = 'A' THEN 'Absent' WHEN ad.AM = 'L' THEN 'Leave' ELSE 'Present' END, 'Present' ) AS AM_Status, COALESCE( CASE WHEN ad.PM = 'A' THEN 'Absent' WHEN ad.PM = 'L' THEN 'Leave' ELSE 'Present' END, 'Present' ) AS PM_Status FROM student_master_data smd LEFT JOIN attendance_daily ad ON smd.Id_No = ad.Id_No AND ad.Date = ? WHERE smd.Stu_Class IN ('PreKG','LKG','UKG','1 CLASS','2 CLASS','3 CLASS','4 CLASS','5 CLASS','6 CLASS','7 CLASS','8 CLASS','9 CLASS','10 CLASS') ORDER BY FIELD(smd.Stu_Class, 'PreKG', 'LKG', 'UKG', '1 CLASS', '2 CLASS', '3 CLASS', '4 CLASS', '5 CLASS', '6 CLASS', '7 CLASS', '8 CLASS', '9 CLASS', '10 CLASS'),FIELD(smd.Stu_Section, 'A', 'B', 'C', 'D');",
        [Date],
        (err, rows) => {
          if (err) {
            return res.json({ success: false, message: err });
          }
          let filtered_rows = { AM: {}, PM: {}, Today: {} };
          filtered_rows["AM"]["Present"] = rows.filter(
            (student) =>
              submitted_classes["AM"].includes(
                `${student.Class} ${student.Section}`,
              ) && student.AM_Status == "Present",
          );
          filtered_rows["AM"]["Absent"] = rows.filter(
            (student) =>
              submitted_classes["AM"].includes(
                `${student.Class} ${student.Section}`,
              ) && student.AM_Status == "Absent",
          );
          filtered_rows["AM"]["Leave"] = rows.filter(
            (student) =>
              submitted_classes["AM"].includes(
                `${student.Class} ${student.Section}`,
              ) && student.AM_Status == "Leave",
          );
          filtered_rows["AM"]["Not Submitted"] = rows.filter(
            (student) =>
              !submitted_classes["AM"].includes(
                `${student.Class} ${student.Section}`,
              ),
          );
          filtered_rows["PM"]["Present"] = rows.filter(
            (student) =>
              submitted_classes["PM"].includes(
                `${student.Class} ${student.Section}`,
              ) && student.PM_Status == "Present",
          );
          filtered_rows["PM"]["Absent"] = rows.filter(
            (student) =>
              submitted_classes["PM"].includes(
                `${student.Class} ${student.Section}`,
              ) && student.PM_Status == "Absent",
          );
          filtered_rows["PM"]["Leave"] = rows.filter(
            (student) =>
              submitted_classes["PM"].includes(
                `${student.Class} ${student.Section}`,
              ) && student.PM_Status == "Leave",
          );
          filtered_rows["PM"]["Not Submitted"] = rows.filter(
            (student) =>
              !submitted_classes["PM"].includes(
                `${student.Class} ${student.Section}`,
              ),
          );
          filtered_rows["Today"]["Present"] = rows.filter(
            (student) =>
              (submitted_classes["AM"].includes(
                `${student.Class} ${student.Section}`,
              ) ||
                submitted_classes["PM"].includes(
                  `${student.Class} ${student.Section}`,
                )) &&
              (student.AM_Status === "Present" ||
                student.PM_Status === "Present"),
          );

          filtered_rows["Today"]["Leave"] = rows.filter(
            (student) =>
              (submitted_classes["AM"].includes(
                `${student.Class} ${student.Section}`,
              ) ||
                submitted_classes["PM"].includes(
                  `${student.Class} ${student.Section}`,
                )) &&
              (student.AM_Status === "Leave" ||
                student.PM_Status === "Leave") &&
              student.AM_Status !== "Present" &&
              student.PM_Status !== "Present",
          );

          filtered_rows["Today"]["Absent"] = rows.filter(
            (student) =>
              (submitted_classes["AM"].includes(
                `${student.Class} ${student.Section}`,
              ) ||
                submitted_classes["PM"].includes(
                  `${student.Class} ${student.Section}`,
                )) &&
              (student.AM_Status === "Absent" ||
                student.PM_Status === "Absent") &&
              student.AM_Status !== "Present" &&
              student.PM_Status !== "Present" &&
              student.AM_Status !== "Leave" &&
              student.PM_Status !== "Leave",
          );
          filtered_rows["Today"]["Not Submitted"] = rows.filter(
            (student) =>
              !submitted_classes["AM"].includes(
                `${student.Class} ${student.Section}`,
              ) &&
              !submitted_classes["PM"].includes(
                `${student.Class} ${student.Section}`,
              ),
          );

          return res.json({
            success: true,
            data: rows,
            filtered_data: filtered_rows,
          });
        },
      );
    });
  } catch (err) {
    logger.error({
      label: "/getstudentattendance",
      message: err,
      timestamp: new Date().toLocaleString(undefined, {
        timeZone: "Asia/Kolkata",
      }),
    });
  }
});

app.post("/getvanattendance", (req, res) => {
  try {
    let { Date } = req.body;
    getConnection((err, connection) => {
      if (err)
        return res.json({
          success: false,
          message: "Database connection error",
        });
      let submitted_routes = { AM: [], PM: [] };
      let routes = [];
      function getRoutes() {
        return new Promise((resolve, reject) => {
          connection.query(
            "SELECT Van_Route FROM `van_route` ORDER BY Van_Route",
            (er, rows) => {
              if (er) {
                return res.json({ success: false, message: er });
              }
              routes = rows.map((route) => route["Van_Route"]);
              resolve(routes);
            },
          );
        });
      }
      function getSubmittedRoutes() {
        return new Promise((resolve, reject) => {
          connection.query(
            "SELECT * FROM `van_attendance` WHERE Date = ?",
            [Date],
            (err, rows) => {
              if (err) {
                return res.json({ success: false, message: err });
              }
              submitted_routes["AM"] = rows
                .filter((row) => row["AM_Status"] == "Submitted")
                .map((row) => row["Route"]);

              submitted_routes["PM"] = rows
                .filter((row) => row["PM_Status"] == "Submitted")
                .map((row) => row["Route"]);
              resolve(submitted_routes);
            },
          );
        });
      }
      function getAttendanceData() {
        return new Promise((resolve, reject) => {
          connection.query(
            "SELECT smd.Id_No,smd.First_Name,smd.Stu_Class AS Class,smd.Stu_Section AS Section,smd.Van_Route,COALESCE( CASE WHEN vad.AM = 'A' THEN 'Absent' ELSE 'Present' END, 'Present' ) AS AM_Status, COALESCE( CASE WHEN vad.PM = 'A' THEN 'Absent' ELSE 'Present' END, 'Present' ) AS PM_Status FROM student_master_data smd LEFT JOIN van_attendance_daily vad ON smd.Id_No = vad.Id_No AND vad.Date = ? WHERE smd.Stu_Class IN ('PreKG','LKG','UKG','1 CLASS','2 CLASS','3 CLASS','4 CLASS','5 CLASS','6 CLASS','7 CLASS','8 CLASS','9 CLASS','10 CLASS') AND smd.Van_Route IN ('" +
              routes.join("','") +
              "') ORDER BY Van_Route",
            [Date],
            (err, rows) => {
              if (err) {
                return res.json({ success: false, message: err });
              }
              let filtered_rows = { AM: {}, PM: {}, Today: {} };
              filtered_rows["AM"]["Present"] = rows.filter(
                (student) =>
                  submitted_routes["AM"].includes(student.Van_Route) &&
                  student.AM_Status == "Present",
              );
              filtered_rows["AM"]["Absent"] = rows.filter(
                (student) =>
                  submitted_routes["AM"].includes(student.Van_Route) &&
                  student.AM_Status == "Absent",
              );
              filtered_rows["AM"]["Not Submitted"] = rows.filter(
                (student) =>
                  !submitted_routes["AM"].includes(student.Van_Route),
              );
              filtered_rows["PM"]["Present"] = rows.filter(
                (student) =>
                  submitted_routes["PM"].includes(student.Van_Route) &&
                  student.PM_Status == "Present",
              );
              filtered_rows["PM"]["Absent"] = rows.filter(
                (student) =>
                  submitted_routes["PM"].includes(student.Van_Route) &&
                  student.PM_Status == "Absent",
              );
              filtered_rows["PM"]["Not Submitted"] = rows.filter(
                (student) =>
                  !submitted_routes["PM"].includes(student.Van_Route),
              );
              filtered_rows["Today"]["Present"] = rows.filter(
                (student) =>
                  (submitted_routes["AM"].includes(student.Van_Route) ||
                    submitted_routes["PM"].includes(student.Van_Route)) &&
                  (student.AM_Status === "Present" ||
                    student.PM_Status === "Present"),
              );

              filtered_rows["Today"]["Absent"] = rows.filter(
                (student) =>
                  (submitted_routes["AM"].includes(student.Van_Route) ||
                    submitted_routes["PM"].includes(student.Van_Route)) &&
                  (student.AM_Status === "Absent" ||
                    student.PM_Status === "Absent") &&
                  student.AM_Status !== "Present" &&
                  student.PM_Status !== "Present",
              );
              filtered_rows["Today"]["Not Submitted"] = rows.filter(
                (student) =>
                  !submitted_routes["AM"].includes(student.Van_Route) &&
                  !submitted_routes["PM"].includes(student.Van_Route),
              );
              resolve(filtered_rows);

              return res.json({
                success: true,
                data: rows,
                filtered_data: filtered_rows,
              });
            },
          );
        });
      }
      Promise.resolve(getRoutes()).then(() => {
        Promise.resolve(getSubmittedRoutes()).then(() => {
          Promise.resolve(getAttendanceData()).then(() => {
            //console.log("Done");
          });
        });
      });
    });
  } catch (err) {
    logger.error({
      label: "/getvanattendance",
      message: err,
      timestamp: new Date().toLocaleString(undefined, {
        timeZone: "Asia/Kolkata",
      }),
    });
  }
});

app.post("/admin/resetpassword", (req, res) => {
  try {
    let { Username, OldPassword, NewPassword } = req.body;
    getConnection((err, connection) => {
      if (err) {
        return res.json({ success: false, message: err });
      }
      connection.query(
        "SELECT * FROM `admin` WHERE Admin_Id_No = ? AND BINARY Admin_Password = ?",
        [Username, OldPassword],
        (err, result) => {
          if (err) {
            return res.json({ success: false, message: err });
          }
          if (result.length == 0) {
            return res.json({
              success: false,
              message: "Invalid Old Password",
            });
          }
          bcrypt.hash(NewPassword, 10).then((hashed) => {
            let hashed_pass = hashed.replace("$2b$", "$2y$");
            connection.query(
              "UPDATE `admin` SET Admin_Password = ?,Admin_Hash = ? WHERE Admin_Id_No = ?",
              [NewPassword, hashed_pass, Username],
              (err, result) => {
                if (err) {
                  return res.json({ success: false, message: err });
                }
                return res.json({
                  success: true,
                  message: "Password Updated Successfully",
                });
              },
            );
          });
        },
      );
    });
  } catch (err) {
    logger.error({
      label: "/admin/resetpassword",
      message: err,
      timestamp: new Date().toLocaleString(undefined, {
        timeZone: "Asia/Kolkata",
      }),
    });
  }
});

app.post("/getroutes", (req, res) => {
  try {
    getConnection((err, connection) => {
      if (err) {
        return res.json({ success: false, message: err });
      }
      connection.query(
        "SELECT * FROM `van_route` ORDER BY Van_Route",
        (er, rows) => {
          if (er) {
            return res.json({ success: false, message: er });
          }
          return res.json({
            success: true,
            data: rows.map((row) => row.Van_Route),
          });
        },
      );
    });
  } catch (err) {
    logger.error({
      label: "/getroutes",
      message: err,
      timestamp: new Date().toLocaleString(undefined, {
        timeZone: "Asia/Kolkata",
      }),
    });
  }
});

/* async function sendApplicationSMS() {
  const baseURL = "https://alots.io/v20.0/1028822190304505/messages";

  const headers = {
    "Content-Type": "application/json",
    Authorization: "Bearer 19bcb7e3-4b80-4613-b6fa-80d20fb13ae0",
  };

  const body = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: "919515744884",
    type: "template",
    template: {
      name: "fee_balance_intimation",
      language: { code: "te" },
      components: [
        {
          type: "body",
          parameters: [
            { type: "text", text: "K.Sarath Chandra Reddy" },
            { type: "text", text: "10" },
            { type: "text", text: "10000" },
          ],
        },
      ],
    },
  };

  try {
    const resp = await axios.post(baseURL, body, { headers });

    if (resp.data?.messages?.[0]?.id) {
      return { success: true };
    } else {
      return { success: false, message: "Failed to Send SMS" };
    }
  } catch (err) {
    console.log("Error:", err.message);
    return { success: false, message: err.message };
  }
} */

async function sendApplicationSMS(name, application_no, mobile) {
  try {
    // 1. Construct message
    let text = `Dear Sir/Madam, Thank you for showing interest in enrolling your child ${name} in our school. Your child's application number is ${application_no}. We assure you that both you and your child will have a satisfying and enriching experience with us upon joining our institution. Warm regards, Principal,Victory Schools,Kodur `;

    // 2. URL encode message
    const encodedText = encodeURIComponent(text);

    // 3. Build API URL (hardcoded credentials)
    const url = `https://www.alots.in/sms-panel/api/http/index.php?username=victoryschool&apikey=2A26D-FA42A&apirequest=Text&sender=VICKDR&mobile=${mobile}&message=${encodedText}&route=TRANS&TemplateID=1707177390308117458&format=JSON`;

    // 4. Call API (GET request)
    const response = await fetch(url);

    // 5. Get response (try JSON, fallback to text)
    let data;
    try {
      data = await response.json();
    } catch (e) {
      data = await response.text();
    }

    // 7. Return basic status (you can refine later)
    if (data?.status === "success") {
      return { success: true, data };
    } else {
      return {
        success: false,
        message: data?.message || "SMS Failed",
        data,
      };
    }
  } catch (err) {
    console.log("SMS Error:", err.message);
    return { success: false, message: err.message };
  }
}

app.post("/get_user_list", (req, res) => {
  try {
    const { Branch, Type } = req.body;
    let db = null,
      table = null,
      query = null;
    if (Branch == "VHS") {
      db = "victory_db";
    } else if (Branch == "FGS") {
      db = "futuregen_db";
    }
    if (Type == "Admin") {
      table = "admin";
      query = `SELECT Admin_Id_No AS Id_No, Admin_Name AS Name FROM ${db}.${table}`;
    } else if (Type == "Faculty") {
      table = "employee_master_data";
      query = `SELECT Emp_Id AS Id_No, Emp_First_Name AS Name FROM ${db}.${table} WHERE Status = 'Working'`;
    }
    if (Branch && Type && query) {
      getConnection((err, connection) => {
        if (err) {
          return res.json({ success: false, message: err });
        }
        connection.query(query, (err, rows) => {
          if (err) {
            connection.release();
            return res.json({ success: false, message: err });
          }
          return res.json({
            success: true,
            data: { User_List: rows, Created_User_Table: `${db}.${table}` },
          });
        });
      });
    } else {
      return res.json({ success: false, message: "Branch,Type are Mandatory" });
    }
  } catch (err) {
    logger.error({
      label: "/get_user_list",
      message: err,
      timestamp: new Date().toLocaleString(undefined, {
        timeZone: "Asia/Kolkata",
      }),
    });
  }
});

app.post("/generateapplicationpdf", async (req, res) => {
  try {
    const { details, App_No, flow_type } = req.body;

    if (!details || !App_No) {
      return res.json({
        success: false,
        message: "Invalid payload",
      });
    }

    getCentralConnection(async (err, connection) => {
      if (err) {
        return res.json({ success: false, message: err });
      }

      try {
        // -----------------------------
        // FETCH REFERRED CONTACT
        // -----------------------------
        let referredContact = "-";

        if (details.Owner_Table && details.Owner_Id) {
          try {
            const [db, tbl] = details.Owner_Table.split(".");
            const column = tbl === "admin" ? "Admin_Id_No" : "Emp_Id";

            const result = await new Promise((resolve, reject) => {
              connection.query(
                `SELECT Mobile FROM ${db}.${tbl} WHERE ${column} = ? LIMIT 1`,
                [details.Owner_Id],
                (err, res) => {
                  if (err) reject(err);
                  else resolve(res);
                },
              );
            });

            if (result.length > 0) {
              referredContact = result[0].Mobile || "-";
            }
          } catch (e) {
            console.log("Referred Contact Error:", e);
          }
        }

        // -----------------------------
        // FETCH SCHOOL DETAILS
        // -----------------------------
        let schoolAddress = "";
        let Map_Link = "";
        let Branch_Name = "";
        let Media_Root_Dir = "";

        try {
          const schoolResult = await new Promise((resolve, reject) => {
            connection.query(
              "SELECT * FROM school_master WHERE School_Code = ?",
              [details.Branch],
              (err, res) => {
                if (err) reject(err);
                else resolve(res);
              },
            );
          });

          if (schoolResult.length > 0) {
            schoolAddress = schoolResult[0].School_Address || "";
            Map_Link = schoolResult[0].Map_Link || "";
            Branch_Name = schoolResult[0].display_name || "";
            Media_Root_Dir = schoolResult[0].Media_Root_Dir || "";
          }
        } catch (e) {
          console.log("School Fetch Error:", e);
        }

        const html = `
                                  <!Doctype html>
                                    <html lang="en">
                                      <head>
                                        <meta charset="UTF-8" />
                                        <title>Application_${App_No}</title>

                                        <style>
                                          body {
                                            font-family: "Times New Roman", serif;
                                            background: #f5f5f5;
                                            margin: 0;
                                            padding: 0;
                                          }

                                          .page {
                                            width: 794px;
                                            margin: 0 auto;
                                            background: #ffffff;
                                            padding: 30px 40px;
                                            box-shadow: 0 0 10px rgba(0, 0, 0, 0.1);
                                          }

                                          .header {
                                            width: 100%;
                                          }

                                          /* Row layout */
                                          .header-row {
                                            display: flex;
                                            align-items: center;
                                            justify-content: space-between;
                                          }

                                          /* LEFT */
                                          .logo-container {
                                            width: 120px;
                                          }

                                          .logo {
                                            width: 100px;
                                          }

                                          /* CENTER */
                                          .center-container {
                                            flex: 1;
                                            text-align: center;
                                          }

                                          .school-name {
                                            font-size: 26px;
                                            font-weight: bold;
                                            color: #1f4e3d;
                                            letter-spacing: 1px;
                                          }

                                          .tagline {
                                            font-style: italic;
                                            margin-top: 6px;
                                            color: #444;
                                            font-size: 14px;
                                          }

                                          /* RIGHT */
                                          .address {
                                            width: 200px;
                                            text-align: right;
                                            font-size: 13px;
                                            line-height: 1.5;
                                            color: #333;
                                          }

                                          .map-link {
                                            margin-top: 6px;
                                          }

                                          .map-icon {
                                            width: 12px;
                                            vertical-align: middle;
                                            margin-right: 4px;
                                          }

                                          .map-link a {
                                            font-weight: bold;
                                            font-size: 12px;
                                          }

                                          /* TITLE */
                                          .title {
                                            margin-top: 15px;
                                            text-align: center;
                                            font-size: 20px;
                                            font-weight: bold;
                                            color: #1f4e3d;
                                          }

                                          /* LINE */
                                          hr {
                                            margin: 15px 0;
                                            border: 0.5px solid #ccc;
                                          }

                                          .section {
                                            margin-top: 20px;
                                          }

                                          .section-header {
                                            background: linear-gradient(to right, #1f4e3d, #2f6e55);
                                            color: #fff;
                                            padding: 8px 12px;
                                            font-weight: bold;
                                            border-radius: 5px 5px 0 0;
                                          }

                                          table {
                                            width: 100%;
                                            border-collapse: collapse;
                                            font-size: 14px;
                                          }

                                          td {
                                            border: 1px solid #ccc;
                                            padding: 8px;
                                          }

                                          td.label {
                                            font-weight: bold;
                                            width: 25%;
                                            background: #f1f1f1;
                                          }

                                          td.value {
                                            width: 25%;
                                          }

                                          .checkbox-row {
                                            display: flex;
                                            gap: 20px;
                                          }

                                          .footer {
                                            margin-top: 30px;
                                            text-align: center;
                                            font-weight: bold;
                                            color: #1f4e3d;
                                          }
                                        </style>
                                      </head>

                                      <body>
                                        <div class="page">
                                          <!-- HEADER -->
                                          <div class="header">
                                            <div class="header-row">
                                              <!-- Left: Logo -->
                                              <div class="logo-container">
                                                <img
                                                  src="https://victoryschools.in${Media_Root_Dir}/Victory Logo.png"
                                                  class="logo"
                                                />
                                              </div>

                                              <!-- Center: School Name + Tagline -->
                                              <div class="center-container">
                                                <div class="school-name">${Branch_Name}</div>
                                                <div class="tagline">"Character is Crown and Glory of Life"</div>
                                              </div>

                                              <!-- Right: Address -->
                                              <div class="address">
                                                ${schoolAddress.replace(/,/g, "<br/>")}
                                                <div class="map-link">
                                                  <img
                                                    src="https://cdn-icons-png.flaticon.com/512/684/684908.png"
                                                    class="map-icon"
                                                  />
                                                  <a href="${Map_Link}" target="_blank">Navigate to School</a>
                                                </div>
                                              </div>
                                            </div>

                                            <hr />

                                            <div class="title">STUDENT APPLICATION DETAILS</div>
                                          </div>

                                          <!-- PERSONAL DETAILS -->
                                          <div class="section">
                                            <div class="section-header">Student Personal Details</div>
                                            <table>
                                              <tr>
                                                <td class="label">Application No:</td>
                                                <td class="value">${App_No || "-"}</td>
                                                <td class="label">First Name:</td>
                                                <td class="value">${details.First_Name || ""}</td>
                                              </tr>

                                              <tr>
                                                <td class="label">Surname:</td>
                                                <td class="value">${details.Sur_Name || ""}</td>
                                                <td class="label">Mother Name:</td>
                                                <td class="value">${details.Mother_Name || ""}</td>
                                              </tr>

                                              <tr>
                                                <td class="label">Father Name:</td>
                                                <td class="value">${details.Father_Name || ""}</td>
                                                <td class="label">Date of Birth:</td>
                                                <td class="value">${details.DOB || ""}</td>
                                              </tr>

                                              <tr>
                                                <td class="label">Gender:</td>
                                                <td class="value">${details.Gender || ""}</td>
                                                <td class="label">Mobile Number:</td>
                                                <td class="value">${details.Mobile || ""}</td>
                                              </tr>

                                              <tr>
                                                <td class="label">Student Aadhar:</td>
                                                <td class="value">${details.Aadhar || "-"}</td>
                                                <td class="label">Father Aadhar:</td>
                                                <td class="value">${details.Father_Aadhar || "-"}</td>
                                              </tr>

                                              <tr>
                                                <td class="label">Mother Aadhar:</td>
                                                <td class="value">${details.Mother_Aadhar || "-"}</td>
                                                <td class="label">Class Applied:</td>
                                                <td class="value">${details.Class_Applied || ""}</td>
                                              </tr>

                                              <tr>
                                                <td class="label">Previous Class:</td>
                                                <td class="value">${details.Prev_Class || "-"}</td>
                                                <td class="label">Previous School:</td>
                                                <td class="value">${details.Previous_School || "-"}</td>
                                              </tr>
                                            </table>
                                          </div>

                                          <!-- ADDRESS -->
                                          <div class="section">
                                            <div class="section-header">Address Details</div>
                                            <table>
                                              <tr>
                                                <td class="label">House No:</td>
                                                <td class="value">${details.House_No || "-"}</td>
                                                <td class="label">Area / Street:</td>
                                                <td class="value">${details.Area || ""}</td>
                                              </tr>

                                              <tr>
                                                <td class="label">Village:</td>
                                                <td class="value">${details.Village || ""}</td>
                                                <td class="label"></td>
                                                <td class="value"></td>
                                              </tr>
                                            </table>
                                          </div>

                                          <!-- OTHER DETAILS -->
                                          <div class="section">
                                            <div class="section-header">Other Details</div>
                                            <table>
                                              <tr>
                                                <td class="label">Religion:</td>
                                                <td class="value">${details.Religion || ""}</td>
                                                <td class="label">Student Type:</td>
                                                <td class="value">
                                                  <div class="checkbox-row">
                                                    <span>${details.Student_Type === "Day Scholar" ? "☑" : "☐"} Day Scholar</span>
                                                    <span>${details.Student_Type === "Hosteller" ? "☑" : "☐"} Hosteller</span>
                                                    <span>${details.Student_Type === "Vanner" ? "☑" : "☐"} Vanner</span>
                                                  </div>
                                                </td>
                                              </tr>

                                              <tr>
                                                <td class="label">Caste:</td>
                                                <td class="value">${details.Caste || ""}</td>
                                                <td class="label">Van Route:</td>
                                                <td class="value">
                                                  ${details.Student_Type != "Vanner" ? "Not Opted" : details.Van_Route || "-"}
                                                </td>
                                              </tr>

                                              <tr>
                                                <td class="label">Category:</td>
                                                <td class="value">${details.Category || ""}</td>
                                                <td class="label">Branch:</td>
                                                <td class="value">${Branch_Name} (${details.Branch || ""})</td>
                                              </tr>

                                              <tr>
                                                <td class="label">Referred By:</td>
                                                <td class="value">${details.Referred_By || "-"}</td>
                                                <td class="label">Reference Contact:</td>
                                                <td class="value">${referredContact || "-"}</td>
                                              </tr>
                                            </table>
                                          </div>

                                          <!-- PAYMENT DETAILS -->
                                          <div class="section">
                                            <div class="section-header">Payment Details</div>
                                            <table>

                                              <tr>
                                                <td class="label">Advance Amount Paid:</td>
                                                <td class="value">${details.Advance_Amount || "No Advance Amount Paid"}</td>
                                                <td class="label">Date of Payment:</td>
                                                <td class="value">
                                                  ${details.DOP || ""}
                                                </td>
                                              </tr>

                                              <tr>
                                                <td class="label">Mode of Payment:</td>
                                                <td class="value">${details.Payment_Type || ""}</td>
                                                
                                                ${
                                                  details.Payment_Type === "UPI"
                                                    ? `<td class="label">Transaction ID:</td>
                                                      <td class="value">${details.Transaction_Id || ""}</td>`
                                                    : ``
                                                }
                                              </tr>
                                            </table>
                                          </div>

                                          <!-- FOOTER -->
                                          <div class="footer">Victory E.M. Schools | Rly. Kodur</div>
                                        </div>
                                      </body>
                                    </html>`;

        const fileName = `Application_${App_No}.pdf`;
        const filePath = path.join(__dirname, fileName);

        let pdfStatus = "failed";
        let uploadData = null;
        let pdfError = null;

        // -----------------------------
        // PDF GENERATION
        // -----------------------------
        try {
          const browser = await puppeteer.launch({
            executablePath:
              "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
            headless: true,
            args: ["--no-sandbox", "--disable-setuid-sandbox"],
          });

          const page = await browser.newPage();
          await page.setContent(html, { waitUntil: "networkidle0" });

          await page.pdf({
            path: filePath,
            format: "A4",
            printBackground: true,
            margin: { top: "0mm", bottom: "0mm", left: "0mm", right: "0mm" },
          });

          await browser.close();

          const formData = new FormDataModule();
          formData.append("File", fs.createReadStream(filePath));
          formData.append("Action", "Application_Creation");
          formData.append("FilePath", details.Branch);
          formData.append("FileName", fileName);

          const uploadRes = await axios.post(
            "http://192.168.1.115/Victory/php/upload_image.php",
            formData,
            { headers: formData.getHeaders() },
          );

          fs.unlinkSync(filePath);

          uploadData = uploadRes.data;
          pdfStatus = "success";
        } catch (err) {
          console.log("PDF Error:", err);
          pdfError = err.message;
        }

        // -----------------------------
        // SMS BLOCK (INDEPENDENT)
        // -----------------------------
        let smsStatus = "failed";
        let smsError = null;
        const isEditFlow = flow_type === "edit";

        if (!isEditFlow) {
          try {
            let mobileNumber = (details.Mobile || "").split(",")[0].trim();

            if (mobileNumber) {
              const smsResp = await sendApplicationSMS(
                details.First_Name,
                App_No,
                mobileNumber,
              );

              if (smsResp.success) {
                smsStatus = "sent";
              } else {
                smsError = smsResp.message;
              }
            } else {
              smsStatus = "skipped";
              smsError = "No mobile";
            }
          } catch (err) {
            console.log("SMS Error:", err);
            smsError = err.message;
          }
        }

        connection.release();

        return res.json({
          success: true,
          App_No,
          upload: uploadData,
          pdf_status: pdfStatus,
          pdf_error: pdfError,
          sms_status: smsStatus,
          sms_error: smsError,
        });
      } catch (err) {
        connection.release();
        return res.json({
          success: false,
          message: err.message,
        });
      }
    });
  } catch (err) {
    return res.json({
      success: false,
      message: err.message,
    });
  }
});

app.post("/createapplication", (req, res) => {
  try {
    const { details } = req.body;

    if (!details) {
      return res.json({ success: false, message: "Invalid payload" });
    }
    console.log(details);

    getCentralConnection((err, connection) => {
      if (err) {
        return res.json({ success: false, message: err });
      }

      // -----------------------------
      // STEP 1 : DUPLICATE CHECK
      // -----------------------------
      const duplicateQuery = `
        SELECT App_Id
        FROM applications
        WHERE First_Name = ?
        AND Sur_Name = ?
        AND Father_Name = ?
        AND DOB = ?
      `;

      connection.query(
        duplicateQuery,
        [
          details.First_Name,
          details.Sur_Name,
          details.Father_Name,
          details.DOB,
        ],
        (err, rows) => {
          if (err) {
            connection.release();
            return res.json({ success: false, message: err });
          }

          if (!details.Duplicate_Ignore && rows.length !== 0) {
            connection.release();
            return res.json({
              success: false,
              status_code: "Duplicate",
              message: "Duplicate Application Found",
            });
          }

          // -----------------------------
          // STEP 2 : NORMALIZATION 🔥
          // -----------------------------
          let Referred_By = null;
          let Owner_Id = null;
          let Owner_Table = null;

          let Created_By_Id = null;
          let Created_By_Name = null;
          let Created_By_Table = null;
          let Created_User_Type = null;

          // ✅ NEW PAYLOAD
          if (details.Owner_Id && details.Created_By_Id) {
            Referred_By = details.Referred_By;
            Owner_Id = details.Owner_Id;
            Owner_Table = details.Owner_Table;

            Created_By_Id = details.Created_By_Id;
            Created_By_Name = details.Created_By_Name;
            Created_By_Table = details.Created_By_Table;
            Created_User_Type = details.Created_User_Type;
          }

          // ✅ OLD PAYLOAD (Faculty)
          else if (details.Created_User_Table && details.Created_By) {
            Referred_By = details.Referred_By;

            Owner_Id = details.Created_By;
            Owner_Table = details.Created_User_Table;

            Created_By_Id = details.Created_By;
            Created_By_Name = details.Referred_By;
            Created_By_Table = details.Created_User_Table;

            Created_User_Type = details.Created_User_Table.includes("admin")
              ? "Admin"
              : "Faculty";
          }

          // ❌ INVALID
          else {
            connection.release();
            return res.json({
              success: false,
              message: "Invalid create payload structure",
            });
          }

          // -----------------------------
          // STEP 3 : TRANSACTION
          // -----------------------------
          connection.beginTransaction((err) => {
            if (err) {
              connection.release();
              return res.json({ success: false, message: err });
            }

            const year = new Date().toLocaleString("en-IN", {
              timeZone: "Asia/Kolkata",
              year: "numeric",
            });

            const lastAppQuery = `
              SELECT App_No
              FROM applications
              WHERE Branch = ?
              AND YEAR(created_at) = ?
              ORDER BY App_No DESC
              LIMIT 1
              FOR UPDATE
            `;

            connection.query(
              lastAppQuery,
              [details.Branch, year],
              async (err, result) => {
                if (err) {
                  return connection.rollback(() => {
                    connection.release();
                    return res.json({ success: false, message: err });
                  });
                }

                let newSeq = 1;

                if (result.length > 0) {
                  const lastSeq = parseInt(result[0].App_No.slice(-3));
                  newSeq = lastSeq + 1;
                }

                const seq = String(newSeq).padStart(3, "0");
                const appNo = `APP${details.Branch}${year}${seq}`;

                // -----------------------------
                // STEP 4 : INSERT
                // -----------------------------
                const insertQuery = `
                  INSERT INTO applications
                  (
                    App_No,
                    First_Name,
                    Sur_Name,
                    Father_Name,
                    Mother_Name,
                    Class_Applied,
                    Prev_Class,
                    Gender,
                    Mobile,
                    DOB,
                    Aadhar,
                    Mother_Aadhar,
                    Father_Aadhar,
                    Religion,
                    Caste,
                    Category,
                    House_No,
                    Area,
                    Village,
                    Previous_School,
                    Van_Route,
                    Referred_By,
                    Student_Type,
                    Advance_Amount,
                    DOP,
                    Payment_Type,
                    Transaction_Id,
                    Branch,
                    Owner_Id,
                    Owner_Table,
                    Created_By_Id,
                    Created_By_Name,
                    Created_By_Table,
                    Created_User_Type,
                    Created_At,
                    Created_Source
                  )
                  VALUES
                  (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, NOW(),'App')
                `;

                connection.query(
                  insertQuery,
                  [
                    appNo,
                    details.First_Name?.trim(),
                    details.Sur_Name?.trim(),
                    details.Father_Name?.trim(),
                    details.Mother_Name?.trim(),
                    details.Class_Applied,
                    details.Prev_Class,
                    details.Gender,
                    details.Mobile?.trim(),
                    details.DOB,
                    details.Aadhar?.trim(),
                    details.Mother_Aadhar?.trim(),
                    details.Father_Aadhar?.trim(),
                    details.Religion,
                    details.Caste?.trim(),
                    details.Category,
                    details.House_No?.trim(),
                    details.Area?.trim(),
                    details.Village?.trim(),
                    details.Previous_School?.trim(),
                    details.Van_Route,
                    Referred_By,
                    details.Student_Type,
                    details.Advance_Amount,
                    details.DOP,
                    details.Payment_Type,
                    details.Transaction_Id?.trim(),
                    details.Branch,
                    Owner_Id,
                    Owner_Table,
                    Created_By_Id,
                    Created_By_Name,
                    Created_By_Table,
                    Created_User_Type,
                  ],
                  async (err) => {
                    if (err) {
                      return connection.rollback(() => {
                        connection.release();
                        return res.json({ success: false, message: err });
                      });
                    }

                    // -----------------------------
                    // STEP 5 : COMMIT
                    // -----------------------------
                    connection.commit(async (err) => {
                      if (err) {
                        return connection.rollback(() => {
                          connection.release();
                          return res.json({ success: false, message: err });
                        });
                      }

                      let finalData = {
                        success: true,
                        App_No: appNo,
                        message: "Application Created Successfully",
                      };

                      // -----------------------------
                      // STEP 6 : PDF + SMS (UNCHANGED)
                      // -----------------------------
                      try {
                        const table = Owner_Table;
                        const id = Owner_Id;

                        let referredContact = "-";
                        let schoolAddress = "";
                        let Map_Link = "";
                        let Branch_Name = "";
                        let Media_Root_Dir = "";

                        try {
                          if (table && id) {
                            const [db, tbl] = table.split(".");
                            const column =
                              tbl === "admin" ? "Admin_Id_No" : "Emp_Id";

                            const query = `SELECT Mobile FROM ${db}.${tbl} WHERE ${column} = ? LIMIT 1`;

                            const result = await new Promise(
                              (resolve, reject) => {
                                connection.query(query, [id], (err, res) => {
                                  if (err) reject(err);
                                  else resolve(res);
                                });
                              },
                            );

                            if (result.length > 0) {
                              referredContact = result[0].Mobile || "-";
                            }

                            const schoolResult = await new Promise(
                              (resolve, reject) => {
                                connection.query(
                                  "SELECT * FROM school_master WHERE School_Code = ?",
                                  [details.Branch],
                                  (err, res) => {
                                    if (err) reject(err);
                                    else resolve(res);
                                  },
                                );
                              },
                            );

                            if (schoolResult.length > 0) {
                              schoolAddress =
                                schoolResult[0].School_Address || "";
                              Map_Link = schoolResult[0].Map_Link || "";
                              Branch_Name = schoolResult[0].display_name || "";
                              Media_Root_Dir =
                                schoolResult[0].Media_Root_Dir || "";
                            }
                          }
                        } catch (e) {
                          console.log("Referred Contact Fetch Error:", e);
                        }

                        const html = `
                                  <!Doctype html>
                                    <html lang="en">
                                      <head>
                                        <meta charset="UTF-8" />
                                        <title>Application_${appNo}</title>

                                        <style>
                                          body {
                                            font-family: "Times New Roman", serif;
                                            background: #f5f5f5;
                                            margin: 0;
                                            padding: 0;
                                          }

                                          .page {
                                            width: 794px;
                                            margin: 0 auto;
                                            background: #ffffff;
                                            padding: 30px 40px;
                                            box-shadow: 0 0 10px rgba(0, 0, 0, 0.1);
                                          }

                                          .header {
                                            width: 100%;
                                          }

                                          /* Row layout */
                                          .header-row {
                                            display: flex;
                                            align-items: center;
                                            justify-content: space-between;
                                          }

                                          /* LEFT */
                                          .logo-container {
                                            width: 120px;
                                          }

                                          .logo {
                                            width: 100px;
                                          }

                                          /* CENTER */
                                          .center-container {
                                            flex: 1;
                                            text-align: center;
                                          }

                                          .school-name {
                                            font-size: 26px;
                                            font-weight: bold;
                                            color: #1f4e3d;
                                            letter-spacing: 1px;
                                          }

                                          .tagline {
                                            font-style: italic;
                                            margin-top: 6px;
                                            color: #444;
                                            font-size: 14px;
                                          }

                                          /* RIGHT */
                                          .address {
                                            width: 200px;
                                            text-align: right;
                                            font-size: 13px;
                                            line-height: 1.5;
                                            color: #333;
                                          }

                                          .map-link {
                                            margin-top: 6px;
                                          }

                                          .map-icon {
                                            width: 12px;
                                            vertical-align: middle;
                                            margin-right: 4px;
                                          }

                                          .map-link a {
                                            font-weight: bold;
                                            font-size: 12px;
                                          }

                                          /* TITLE */
                                          .title {
                                            margin-top: 15px;
                                            text-align: center;
                                            font-size: 20px;
                                            font-weight: bold;
                                            color: #1f4e3d;
                                          }

                                          /* LINE */
                                          hr {
                                            margin: 15px 0;
                                            border: 0.5px solid #ccc;
                                          }

                                          .section {
                                            margin-top: 20px;
                                          }

                                          .section-header {
                                            background: linear-gradient(to right, #1f4e3d, #2f6e55);
                                            color: #fff;
                                            padding: 8px 12px;
                                            font-weight: bold;
                                            border-radius: 5px 5px 0 0;
                                          }

                                          table {
                                            width: 100%;
                                            border-collapse: collapse;
                                            font-size: 14px;
                                          }

                                          td {
                                            border: 1px solid #ccc;
                                            padding: 8px;
                                          }

                                          td.label {
                                            font-weight: bold;
                                            width: 25%;
                                            background: #f1f1f1;
                                          }

                                          td.value {
                                            width: 25%;
                                          }

                                          .checkbox-row {
                                            display: flex;
                                            gap: 20px;
                                          }

                                          .footer {
                                            margin-top: 30px;
                                            text-align: center;
                                            font-weight: bold;
                                            color: #1f4e3d;
                                          }
                                        </style>
                                      </head>

                                      <body>
                                        <div class="page">
                                          <!-- HEADER -->
                                          <div class="header">
                                            <div class="header-row">
                                              <!-- Left: Logo -->
                                              <div class="logo-container">
                                                <img
                                                  src="https://victoryschools.in${Media_Root_Dir}/Victory Logo.png"
                                                  class="logo"
                                                />
                                              </div>

                                              <!-- Center: School Name + Tagline -->
                                              <div class="center-container">
                                                <div class="school-name">${Branch_Name}</div>
                                                <div class="tagline">"Character is Crown and Glory of Life"</div>
                                              </div>

                                              <!-- Right: Address -->
                                              <div class="address">
                                                ${schoolAddress.replace(/,/g, "<br/>")}
                                                <div class="map-link">
                                                  <img
                                                    src="https://cdn-icons-png.flaticon.com/512/684/684908.png"
                                                    class="map-icon"
                                                  />
                                                  <a href="${Map_Link}" target="_blank">Navigate to School</a>
                                                </div>
                                              </div>
                                            </div>

                                            <hr />

                                            <div class="title">STUDENT APPLICATION DETAILS</div>
                                          </div>

                                          <!-- PERSONAL DETAILS -->
                                          <div class="section">
                                            <div class="section-header">Student Personal Details</div>
                                            <table>
                                              <tr>
                                                <td class="label">Application No:</td>
                                                <td class="value">${appNo || "-"}</td>
                                                <td class="label">First Name:</td>
                                                <td class="value">${details.First_Name || ""}</td>
                                              </tr>

                                              <tr>
                                                <td class="label">Surname:</td>
                                                <td class="value">${details.Sur_Name || ""}</td>
                                                <td class="label">Mother Name:</td>
                                                <td class="value">${details.Mother_Name || ""}</td>
                                              </tr>

                                              <tr>
                                                <td class="label">Father Name:</td>
                                                <td class="value">${details.Father_Name || ""}</td>
                                                <td class="label">Date of Birth:</td>
                                                <td class="value">${details.DOB || ""}</td>
                                              </tr>

                                              <tr>
                                                <td class="label">Gender:</td>
                                                <td class="value">${details.Gender || ""}</td>
                                                <td class="label">Mobile Number:</td>
                                                <td class="value">${details.Mobile || ""}</td>
                                              </tr>

                                              <tr>
                                                <td class="label">Student Aadhar:</td>
                                                <td class="value">${details.Aadhar || "-"}</td>
                                                <td class="label">Father Aadhar:</td>
                                                <td class="value">${details.Father_Aadhar || "-"}</td>
                                              </tr>

                                              <tr>
                                                <td class="label">Mother Aadhar:</td>
                                                <td class="value">${details.Mother_Aadhar || "-"}</td>
                                                <td class="label">Class Applied:</td>
                                                <td class="value">${details.Class_Applied || ""}</td>
                                              </tr>

                                              <tr>
                                                <td class="label">Previous Class:</td>
                                                <td class="value">${details.Prev_Class || "-"}</td>
                                                <td class="label">Previous School:</td>
                                                <td class="value">${details.Previous_School || "-"}</td>
                                              </tr>
                                            </table>
                                          </div>

                                          <!-- ADDRESS -->
                                          <div class="section">
                                            <div class="section-header">Address Details</div>
                                            <table>
                                              <tr>
                                                <td class="label">House No:</td>
                                                <td class="value">${details.House_No || "-"}</td>
                                                <td class="label">Area / Street:</td>
                                                <td class="value">${details.Area || ""}</td>
                                              </tr>

                                              <tr>
                                                <td class="label">Village:</td>
                                                <td class="value">${details.Village || ""}</td>
                                                <td class="label"></td>
                                                <td class="value"></td>
                                              </tr>
                                            </table>
                                          </div>

                                          <!-- OTHER DETAILS -->
                                          <div class="section">
                                            <div class="section-header">Other Details</div>
                                            <table>
                                              <tr>
                                                <td class="label">Religion:</td>
                                                <td class="value">${details.Religion || ""}</td>
                                                <td class="label">Student Type:</td>
                                                <td class="value">
                                                  <div class="checkbox-row">
                                                    <span>${details.Student_Type === "Day Scholar" ? "☑" : "☐"} Day Scholar</span>
                                                    <span>${details.Student_Type === "Hosteller" ? "☑" : "☐"} Hosteller</span>
                                                    <span>${details.Student_Type === "Vanner" ? "☑" : "☐"} Vanner</span>
                                                  </div>
                                                </td>
                                              </tr>

                                              <tr>
                                                <td class="label">Caste:</td>
                                                <td class="value">${details.Caste || ""}</td>
                                                <td class="label">Van Route:</td>
                                                <td class="value">
                                                  ${details.Student_Type != "Vanner" ? "Not Opted" : details.Van_Route || "-"}
                                                </td>
                                              </tr>

                                              <tr>
                                                <td class="label">Category:</td>
                                                <td class="value">${details.Category || ""}</td>
                                                <td class="label">Branch:</td>
                                                <td class="value">${Branch_Name} (${details.Branch || ""})</td>
                                              </tr>

                                              <tr>
                                                <td class="label">Referred By:</td>
                                                <td class="value">${details.Referred_By || "-"}</td>
                                                <td class="label">Reference Contact:</td>
                                                <td class="value">${referredContact || "-"}</td>
                                              </tr>
                                            </table>
                                          </div>

                                          <!-- PAYMENT DETAILS -->
                                          <div class="section">
                                            <div class="section-header">Payment Details</div>
                                            <table>

                                              <tr>
                                                <td class="label">Advance Amount Paid:</td>
                                                <td class="value">${details.Advance_Amount || "No Advance Amount Paid"}</td>
                                                <td class="label">Date of Payment:</td>
                                                <td class="value">
                                                  ${details.DOP || ""}
                                                </td>
                                              </tr>

                                              <tr>
                                                <td class="label">Mode of Payment:</td>
                                                <td class="value">${details.Payment_Type || ""}</td>
                                                
                                                ${
                                                  details.Payment_Type === "UPI"
                                                    ? `<td class="label">Transaction ID:</td>
                                                      <td class="value">${details.Transaction_Id || ""}</td>`
                                                    : ``
                                                }
                                              </tr>
                                            </table>
                                          </div>

                                          <!-- FOOTER -->
                                          <div class="footer">Victory E.M. Schools | Rly. Kodur</div>
                                        </div>
                                      </body>
                                    </html>`;

                        const fileName = `Application_${appNo}.pdf`;
                        const filePath = path.join(__dirname, fileName);

                        const browser = await puppeteer.launch({
                          executablePath:
                            "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
                          headless: true,
                        });

                        const page = await browser.newPage();
                        await page.setContent(html, { waitUntil: "load" });

                        await page.pdf({
                          path: filePath,
                          format: "A4",
                          printBackground: true,
                          margin: {
                            top: "0mm",
                            bottom: "0mm",
                            left: "0mm",
                            right: "0mm",
                          },
                        });

                        await browser.close();

                        // UPLOAD TO PHP
                        const formData = new FormDataModule();
                        formData.append("File", fs.createReadStream(filePath));
                        formData.append("Action", "Application_Creation");
                        formData.append("FilePath", details.Branch);
                        formData.append("FileName", fileName);

                        const uploadRes = await axios.post(
                          "https://victoryschools.in/Victory/php/upload_image.php",
                          formData,
                          {
                            headers: formData.getHeaders(),
                          },
                        );

                        // Optional: delete local file
                        fs.unlinkSync(filePath);

                        finalData.upload = uploadRes.data;
                      } catch (err) {
                        console.log(err);
                        finalData.message = err;
                      }

                      connection.release();
                      console.log(finalData);

                      try {
                        let mobileNumber = details.Mobile.split(",")[0].trim();
                        const smsResp = await sendApplicationSMS(
                          details.First_Name,
                          appNo,
                          mobileNumber,
                        );

                        if (smsResp.success) {
                          finalData.status_code = 200;
                        } else {
                          finalData.status_code = 502;

                          finalData.message =
                            smsResp.message ||
                            "Application created but SMS sending failed";
                        }
                      } catch (err) {
                        console.log(err);
                        finalData.status_code = 500;
                        finalData.message =
                          "Something went wrong while Sending SMS";
                      }

                      return res.json(finalData);
                    });
                  },
                );
              },
            );
          });
        },
      );
    });
  } catch (err) {
    logger.error({
      label: "/createapplication",
      message: err,
      timestamp: new Date().toLocaleString(undefined, {
        timeZone: "Asia/Kolkata",
      }),
    });
  }
});

app.post("/editapplication", (req, res) => {
  try {
    const { details } = req.body;

    // -----------------------------
    // STEP 1 : VALIDATION
    // -----------------------------
    if (!details || !details.App_No) {
      return res.json({ success: false, message: "Invalid payload" });
    }

    getCentralConnection((err, connection) => {
      if (err) {
        return res.json({ success: false, message: err });
      }

      // -----------------------------
      // STEP 2 : START TRANSACTION
      // -----------------------------
      connection.beginTransaction((err) => {
        if (err) {
          connection.release();
          return res.json({ success: false, message: err });
        }

        // -----------------------------
        // STEP 3 : CHECK APPLICATION EXISTS
        // -----------------------------
        const checkQuery = `
          SELECT App_Id, Branch, Referred_By, Owner_Id, Owner_Table
          FROM applications
          WHERE App_No = ?
          FOR UPDATE
        `;

        connection.query(checkQuery, [details.App_No], async (err, rows) => {
          if (err) {
            return connection.rollback(() => {
              connection.release();
              return res.json({ success: false, message: err });
            });
          }

          if (rows.length === 0) {
            return connection.rollback(() => {
              connection.release();
              return res.json({
                success: false,
                message: "Application not found",
              });
            });
          }

          const Branch = rows[0].Branch;
          let Final_Owner_Id = null;
          let Final_Owner_Table = null;
          let Final_Referred_By = null;

          // ✅ FLOW 1: Admin sent new referral
          if (details.Owner_Id && details.Owner_Table) {
            Final_Owner_Id = details.Owner_Id;
            Final_Owner_Table = details.Owner_Table;
            Final_Referred_By = details.Referred_By;
          }

          // ✅ FLOW 2: Use existing from DB
          else {
            Final_Owner_Id = rows[0].Owner_Id;
            Final_Owner_Table = rows[0].Owner_Table;
            Final_Referred_By = rows[0].Referred_By;
          }

          let Updated_By_Id = null;
          let Updated_By_Name = null;
          let Updated_By_Table = null;
          let Updated_User_Type = null;

          // ✅ NEW PAYLOAD
          if (details.Updated_By_Id && details.Updated_By_Table) {
            Updated_By_Id = details.Updated_By_Id;
            Updated_By_Name = details.Updated_By_Name;
            Updated_By_Table = details.Updated_By_Table;
            Updated_User_Type = details.Updated_User_Type;
          }

          // ✅ OLD PAYLOAD
          else if (details.Updated_User_Table && details.Updated_By) {
            Updated_By_Id = details.Updated_By;
            Updated_By_Table = details.Updated_User_Table;

            Updated_User_Type = details.Updated_User_Table.includes("admin")
              ? "Admin"
              : "Faculty";
          }

          // ❌ INVALID
          else {
            return connection.rollback(() => {
              connection.release();
              return res.json({
                success: false,
                message: "Invalid update payload structure",
              });
            });
          }

          // -----------------------------
          // STEP 4 : FETCH Updated_By_Name
          // -----------------------------

          try {
            if (details.Updated_User_Table && details.Updated_By) {
              const [branchDB, tableName] = details.Updated_By_Table.split(".");

              const column = tableName === "admin" ? "Admin_Id_No" : "Emp_Id";

              const nameColumn =
                tableName === "admin" ? "Admin_Name" : "Emp_First_Name";

              const nameQuery = `
                SELECT ${nameColumn} AS name
                FROM ${branchDB}.${tableName}
                WHERE ${column} = ?
                LIMIT 1
              `;

              const nameResult = await new Promise((resolve, reject) => {
                connection.query(
                  nameQuery,
                  [details.Updated_By],
                  (err, res) => {
                    if (err) reject(err);
                    else resolve(res);
                  },
                );
              });

              if (nameResult.length > 0) {
                Updated_By_Name = nameResult[0].name || "-";
              }
            }
          } catch (e) {
            console.log("Updated_By_Name Fetch Error:", e);
          }

          // -----------------------------
          // STEP 5 : UPDATE APPLICATION
          // -----------------------------

          const updateQuery = `
            UPDATE applications SET
              First_Name = ?,
              Sur_Name = ?,
              Father_Name = ?,
              Mother_Name = ?,
              Class_Applied = ?,
              Prev_Class = ?,
              Gender = ?,
              Mobile = ?,
              DOB = ?,
              Aadhar = ?,
              Mother_Aadhar = ?,
              Father_Aadhar = ?,
              Religion = ?,
              Caste = ?,
              Category = ?,
              House_No = ?,
              Area = ?,
              Village = ?,
              Previous_School = ?,
              Van_Route = ?,
              Referred_By = ?,
              Student_Type = ?,
              Advance_Amount = ?,
              DOP = ?,
              Payment_Type = ?,
              Transaction_Id = ?,
              Owner_Id = ?,
              Owner_Table = ?,
              Updated_By_Id = ?,
              Updated_By_Name = ?,
              Updated_By_Table = ?,
              Updated_User_Type = ?,
              Updated_At = NOW(),
              Updated_Source = 'App'
            WHERE App_No = ?
          `;

          connection.query(
            updateQuery,
            [
              details.First_Name?.trim(),
              details.Sur_Name?.trim(),
              details.Father_Name?.trim(),
              details.Mother_Name?.trim(),
              details.Class_Applied,
              details.Prev_Class,
              details.Gender,
              details.Mobile?.trim(),
              details.DOB,
              details.Aadhar?.trim(),
              details.Mother_Aadhar?.trim(),
              details.Father_Aadhar?.trim(),
              details.Religion,
              details.Caste?.trim(),
              details.Category,
              details.House_No?.trim(),
              details.Area?.trim(),
              details.Village?.trim(),
              details.Previous_School?.trim(),
              details.Van_Route,
              Final_Referred_By,
              details.Student_Type,
              details.Advance_Amount,
              details.DOP,
              details.Payment_Type,
              details.Transaction_Id,
              Final_Owner_Id,
              Final_Owner_Table,
              Updated_By_Id,
              Updated_By_Name,
              Updated_By_Table,
              Updated_User_Type,
              details.App_No,
            ],
            async (err) => {
              if (err) {
                return connection.rollback(() => {
                  connection.release();
                  return res.json({ success: false, message: err });
                });
              }

              // -----------------------------
              // STEP 6 : COMMIT
              // -----------------------------
              connection.commit(async (err) => {
                if (err) {
                  return connection.rollback(() => {
                    connection.release();
                    return res.json({ success: false, message: err });
                  });
                }

                let finalData = {
                  success: true,
                  App_No: details.App_No,
                  message: "Application Updated Successfully",
                };

                // -----------------------------
                // STEP 7 : PDF GENERATION
                // -----------------------------
                try {
                  let referredContact = "-";
                  let schoolAddress = "";
                  let Map_Link = "";
                  let Branch_Name = "";
                  let Media_Root_Dir = "";

                  try {
                    if (Final_Owner_Table && Final_Owner_Id) {
                      const [branchDB, tableName] =
                        Final_Owner_Table.split(".");

                      const column =
                        tableName === "admin" ? "Admin_Id_No" : "Emp_Id";

                      const query = `
                        SELECT Mobile
                        FROM ${branchDB}.${tableName}
                        WHERE ${column} = ?
                        LIMIT 1
                      `;

                      const result = await new Promise((resolve, reject) => {
                        connection.query(
                          query,
                          [Final_Owner_Id],
                          (err, res) => {
                            if (err) reject(err);
                            else resolve(res);
                          },
                        );
                      });

                      if (result.length > 0) {
                        referredContact = result[0].Mobile || "-";
                      }
                    }

                    const schoolResult = await new Promise(
                      (resolve, reject) => {
                        connection.query(
                          "SELECT * FROM school_master WHERE School_Code = ?",
                          [Branch],
                          (err, res) => {
                            if (err) reject(err);
                            else resolve(res);
                          },
                        );
                      },
                    );

                    if (schoolResult.length > 0) {
                      schoolAddress = schoolResult[0].School_Address || "";
                      Map_Link = schoolResult[0].Map_Link || "";
                      Branch_Name = schoolResult[0].display_name || "";
                      Media_Root_Dir = schoolResult[0].Media_Root_Dir || "";
                    }
                  } catch (e) {
                    console.log("PDF Data Fetch Error:", e);
                  }

                  const html = `
                                <!DOCTYPE html>
                                  <html lang="en">
                                    <head>
                                      <meta charset="UTF-8" />
                                      <title>Application_${details.App_No}</title>

                                      <style>
                                        body {
                                          font-family: "Times New Roman", serif;
                                          background: #f5f5f5;
                                          margin: 0;
                                          padding: 0;
                                        }

                                        .page {
                                          width: 794px;
                                          margin: 0 auto;
                                          background: #ffffff;
                                          padding: 30px 40px;
                                          box-shadow: 0 0 10px rgba(0, 0, 0, 0.1);
                                        }

                                        .header {
                                          width: 100%;
                                        }

                                        /* Row layout */
                                        .header-row {
                                          display: flex;
                                          align-items: center;
                                          justify-content: space-between;
                                        }

                                        /* LEFT */
                                        .logo-container {
                                          width: 120px;
                                        }

                                        .logo {
                                          width: 100px;
                                        }

                                        /* CENTER */
                                        .center-container {
                                          flex: 1;
                                          text-align: center;
                                        }

                                        .school-name {
                                          font-size: 26px;
                                          font-weight: bold;
                                          color: #1f4e3d;
                                          letter-spacing: 1px;
                                        }

                                        .tagline {
                                          font-style: italic;
                                          margin-top: 6px;
                                          color: #444;
                                          font-size: 14px;
                                        }

                                        /* RIGHT */
                                        .address {
                                          width: 200px;
                                          text-align: right;
                                          font-size: 13px;
                                          line-height: 1.5;
                                          color: #333;
                                        }

                                        .map-link {
                                          margin-top: 6px;
                                        }

                                        .map-icon {
                                          width: 12px;
                                          vertical-align: middle;
                                          margin-right: 4px;
                                        }

                                        .map-link a {
                                          font-weight: bold;
                                          font-size: 12px;
                                        }

                                        /* TITLE */
                                        .title {
                                          margin-top: 15px;
                                          text-align: center;
                                          font-size: 20px;
                                          font-weight: bold;
                                          color: #1f4e3d;
                                        }

                                        /* LINE */
                                        hr {
                                          margin: 15px 0;
                                          border: 0.5px solid #ccc;
                                        }

                                        .section {
                                          margin-top: 20px;
                                        }

                                        .section-header {
                                          background: linear-gradient(to right, #1f4e3d, #2f6e55);
                                          color: #fff;
                                          padding: 8px 12px;
                                          font-weight: bold;
                                          border-radius: 5px 5px 0 0;
                                        }

                                        table {
                                          width: 100%;
                                          border-collapse: collapse;
                                          font-size: 14px;
                                        }

                                        td {
                                          border: 1px solid #ccc;
                                          padding: 8px;
                                        }

                                        td.label {
                                          font-weight: bold;
                                          width: 25%;
                                          background: #f1f1f1;
                                        }

                                        td.value {
                                          width: 25%;
                                        }

                                        .checkbox-row {
                                          display: flex;
                                          gap: 20px;
                                        }

                                        .footer {
                                          margin-top: 30px;
                                          text-align: center;
                                          font-weight: bold;
                                          color: #1f4e3d;
                                        }
                                      </style>
                                    </head>

                                    <body>
                                      <div class="page">
                                        <!-- HEADER -->
                                        <div class="header">
                                          <div class="header-row">
                                            <!-- Left: Logo -->
                                            <div class="logo-container">
                                              <img
                                                src="https://victoryschools.in${Media_Root_Dir}/Victory Logo.png"
                                                class="logo"
                                              />
                                            </div>

                                            <!-- Center: School Name + Tagline -->
                                            <div class="center-container">
                                              <div class="school-name">${Branch_Name}</div>
                                              <div class="tagline">"Character is Crown and Glory of Life"</div>
                                            </div>

                                            <!-- Right: Address -->
                                            <div class="address">
                                              ${schoolAddress.replace(/,/g, "<br/>")}
                                              <div class="map-link">
                                                <img
                                                  src="https://cdn-icons-png.flaticon.com/512/684/684908.png"
                                                  class="map-icon"
                                                />
                                                <a href="${Map_Link}" target="_blank">Navigate to School</a>
                                              </div>
                                            </div>
                                          </div>

                                          <hr />

                                          <div class="title">STUDENT APPLICATION DETAILS</div>
                                        </div>

                                        <!-- PERSONAL DETAILS -->
                                        <div class="section">
                                          <div class="section-header">Student Personal Details</div>
                                          <table>
                                            <tr>
                                              <td class="label">Application No:</td>
                                              <td class="value">${details.App_No || "-"}</td>
                                              <td class="label">First Name:</td>
                                              <td class="value">${details.First_Name || ""}</td>
                                            </tr>

                                            <tr>
                                              <td class="label">Surname:</td>
                                              <td class="value">${details.Sur_Name || ""}</td>
                                              <td class="label">Mother Name:</td>
                                              <td class="value">${details.Mother_Name || ""}</td>
                                            </tr>

                                            <tr>
                                              <td class="label">Father Name:</td>
                                              <td class="value">${details.Father_Name || ""}</td>
                                              <td class="label">Date of Birth:</td>
                                              <td class="value">${details.DOB || ""}</td>
                                            </tr>

                                            <tr>
                                              <td class="label">Gender:</td>
                                              <td class="value">${details.Gender || ""}</td>
                                              <td class="label">Mobile Number:</td>
                                              <td class="value">${details.Mobile || ""}</td>
                                            </tr>

                                            <tr>
                                              <td class="label">Student Aadhar:</td>
                                              <td class="value">${details.Aadhar || "-"}</td>
                                              <td class="label">Father Aadhar:</td>
                                              <td class="value">${details.Father_Aadhar || "-"}</td>
                                            </tr>

                                            <tr>
                                              <td class="label">Mother Aadhar:</td>
                                              <td class="value">${details.Mother_Aadhar || "-"}</td>
                                              <td class="label">Class Applied:</td>
                                              <td class="value">${details.Class_Applied || ""}</td>
                                            </tr>

                                            <tr>
                                              <td class="label">Previous Class:</td>
                                              <td class="value">${details.Prev_Class || "-"}</td>
                                              <td class="label">Previous School:</td>
                                              <td class="value">${details.Previous_School || "-"}</td>
                                            </tr>
                                          </table>
                                        </div>

                                        <!-- ADDRESS -->
                                        <div class="section">
                                          <div class="section-header">Address Details</div>
                                          <table>
                                            <tr>
                                              <td class="label">House No:</td>
                                              <td class="value">${details.House_No || "-"}</td>
                                              <td class="label">Area / Street:</td>
                                              <td class="value">${details.Area || ""}</td>
                                            </tr>

                                            <tr>
                                              <td class="label">Village:</td>
                                              <td class="value">${details.Village || ""}</td>
                                              <td class="label"></td>
                                              <td class="value"></td>
                                            </tr>
                                          </table>
                                        </div>

                                        <!-- OTHER DETAILS -->
                                        <div class="section">
                                          <div class="section-header">Other Details</div>
                                          <table>
                                            <tr>
                                              <td class="label">Religion:</td>
                                              <td class="value">${details.Religion || ""}</td>
                                              <td class="label">Student Type:</td>
                                              <td class="value">
                                                <div class="checkbox-row">
                                                  <span>${details.Student_Type === "Day Scholar" ? "☑" : "☐"} Day Scholar</span>
                                                  <span>${details.Student_Type === "Hosteller" ? "☑" : "☐"} Hosteller</span>
                                                  <span>${details.Student_Type === "Vanner" ? "☑" : "☐"} Vanner</span>
                                                </div>
                                              </td>
                                            </tr>

                                            <tr>
                                              <td class="label">Caste:</td>
                                              <td class="value">${details.Caste || ""}</td>
                                              <td class="label">Van Route:</td>
                                              <td class="value">
                                                ${details.Student_Type != "Vanner" ? "Not Opted" : details.Van_Route || "-"}
                                              </td>
                                            </tr>

                                            <tr>
                                              <td class="label">Category:</td>
                                              <td class="value">${details.Category || ""}</td>
                                              <td class="label">Branch:</td>
                                              <td class="value">${Branch_Name} (${details.Branch || ""})</td>
                                            </tr>

                                            <tr>
                                              <td class="label">Referred By:</td>
                                              <td class="value">${Final_Referred_By || "-"}</td>
                                              <td class="label">Reference Contact:</td>
                                              <td class="value">${referredContact || "-"}</td>
                                            </tr>
                                          </table>
                                        </div>

                                        <!-- PAYMENT DETAILS -->
                                          <div class="section">
                                            <div class="section-header">Payment Details</div>
                                            <table>

                                              <tr>
                                                <td class="label">Advance Amount Paid:</td>
                                                <td class="value">${details.Advance_Amount || "No Advance Amount Paid"}</td>
                                                <td class="label">Date of Payment:</td>
                                                <td class="value">
                                                  ${details.DOP || ""}
                                                </td>
                                              </tr>

                                              <tr>
                                                <td class="label">Mode of Payment:</td>
                                                <td class="value">${details.Payment_Type || ""}</td>

                                                ${
                                                  details.Payment_Type === "UPI"
                                                    ? `<td class="label">Transaction ID:</td>
                                                      <td class="value">${details.Transaction_Id || ""}</td>`
                                                    : ``
                                                }
                                              </tr>
                                            </table>
                                          </div>

                                        <!-- FOOTER -->
                                        <div class="footer">Victory E.M. Schools | Rly. Kodur</div>
                                      </div>
                                    </body>
                                  </html>`;

                  const fileName = `Application_${details.App_No}.pdf`;
                  const filePath = path.join(__dirname, fileName);

                  const browser = await puppeteer.launch({
                    executablePath:
                      "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
                    headless: true,
                  });

                  const page = await browser.newPage();
                  await page.setContent(html, { waitUntil: "load" });

                  await page.pdf({
                    path: filePath,
                    format: "A4",
                    printBackground: true,
                  });

                  await browser.close();

                  const formData = new FormDataModule();
                  formData.append("File", fs.createReadStream(filePath));
                  formData.append("Action", "Application_Creation");
                  formData.append("FilePath", Branch);
                  formData.append("FileName", fileName);

                  const uploadRes = await axios.post(
                    "https://victoryschools.in/Victory/php/upload_image.php",
                    formData,
                    { headers: formData.getHeaders() },
                  );

                  fs.unlinkSync(filePath);

                  finalData.upload = uploadRes.data;
                } catch (err) {
                  console.log("PDF Error:", err);
                  finalData.message =
                    "Application updated but PDF generation failed";
                }

                connection.release();
                return res.json(finalData);
              });
            },
          );
        });
      });
    });
  } catch (err) {
    logger.error({
      label: "/editapplication",
      message: err,
      timestamp: new Date().toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
      }),
    });
  }
});

app.post("/searchapplication", (req, res) => {
  try {
    const { details } = req.body;

    if (!details) {
      return res.json({ success: false, message: "Invalid payload" });
    }

    const { App_No, First_Name, Sur_Name, Father_Name, Mobile } = details;

    getCentralConnection((err, connection) => {
      if (err) {
        return res.json({ success: false, message: err });
      }

      let conditions = [];
      let params = [];

      if (App_No) {
        conditions.push("App_No = ?");
        params.push(App_No);
      }

      if (First_Name) {
        conditions.push("First_Name LIKE ?");
        params.push(`%${First_Name}%`);
      }

      if (Sur_Name) {
        conditions.push("Sur_Name LIKE ?");
        params.push(`%${Sur_Name}%`);
      }

      if (Father_Name) {
        conditions.push("Father_Name LIKE ?");
        params.push(`%${Father_Name}%`);
      }

      if (Mobile) {
        conditions.push("Mobile = ?");
        params.push(Mobile);
      }

      if (conditions.length === 0) {
        return res.json({
          success: false,
          message: "At least one search criteria required",
        });
      }

      const query = `
        SELECT app.*,sm.Display_Name "Branch_Name" FROM applications app, school_master sm
        WHERE app.Branch = sm.School_Code AND ${conditions.join(" AND ")}
        ORDER BY Created_At DESC
      `;

      connection.query(query, params, (err, results) => {
        connection.release();

        if (err) {
          return res.json({ success: false, message: err });
        }

        return res.json({
          success: true,
          data: results,
        });
      });
    });
  } catch (err) {
    logger.error({
      label: "/searchapplication",
      message: err,
      timestamp: new Date().toLocaleString(undefined, {
        timeZone: "Asia/Kolkata",
      }),
    });
  }
});

app.post("/getapplicationreports", (req, res) => {
  try {
    const { username, filters = {}, Admin = false } = req.body;

    if (!username && !Admin) {
      return res.json({
        success: false,
        message: "Username is required",
      });
    }

    const formatToMySQLDate = (dateStr) => {
      if (!dateStr) return null;
      const [dd, mm, yyyy] = dateStr.split("-");
      return `${yyyy}-${mm}-${dd}`;
    };

    const fromDate = formatToMySQLDate(filters.fromDate);
    const toDate = formatToMySQLDate(filters.toDate);

    getCentralConnection((err, connection) => {
      if (err) {
        return res.json({ success: false, message: err });
      }

      let conditions = [];
      let params = [];

      if (username) {
        conditions.push("app.Created_By_Id = ?");
        params.push(username);
      }

      if (filters.appNo) {
        conditions.push("app.App_No LIKE ?");
        params.push(`%${filters.appNo}%`);
      }

      if (filters.mobile) {
        conditions.push("app.Mobile = ?");
        params.push(`${filters.mobile}`);
      }

      if (filters.classApplied) {
        conditions.push("app.Class_Applied = ?");
        params.push(filters.classApplied);
      }

      if (filters.gender) {
        conditions.push("app.Gender = ?");
        params.push(filters.gender);
      }

      if (filters.branch) {
        conditions.push("app.Branch = ?");
        params.push(filters.branch);
      }

      if (filters.studentType) {
        conditions.push("app.Student_Type = ?");
        params.push(filters.studentType);
      }

      if (filters.vanRoute) {
        conditions.push("app.Van_Route_Id = ?");
        params.push(filters.vanRoute);
      }

      if (filters.area) {
        conditions.push("app.Area LIKE ?");
        params.push(`%${filters.area}%`);
      }

      if (filters.village) {
        conditions.push("app.Village LIKE ?");
        params.push(`%${filters.village}%`);
      }

      if (filters.previousSchool) {
        conditions.push("app.Previous_School LIKE ?");
        params.push(`%${filters.previousSchool}%`);
      }

      if (fromDate && toDate) {
        conditions.push("DATE(app.Created_At) BETWEEN ? AND ?");
        params.push(fromDate, toDate);
      } else if (fromDate) {
        const today = new Date().toISOString().slice(0, 10);
        conditions.push("DATE(app.Created_At) BETWEEN ? AND ?");
        params.push(fromDate, today);
      } else if (toDate) {
        conditions.push("DATE(app.Created_At) <= ?");
        params.push(toDate);
      }

      const query = `
        SELECT 
          app.App_No,
          app.First_Name,
          app.Sur_Name,
          app.Father_Name,
          app.Mobile,
          app.Class_Applied,
          app.Gender,
          app.Student_Type,
          app.Area,
          app.Village,
          app.Previous_School,
          app.Van_Route,
          app.Owner_Id,
          app.Created_By_Id,
          app.Created_At,
          app.Branch,
          sm.Display_Name AS Branch_Name
        FROM applications app
        JOIN school_master sm 
          ON app.Branch = sm.School_Code
        ${conditions.length != 0 ? `WHERE ${conditions.join(" AND ")}` : ``}
        ORDER BY app.Created_At DESC
      `;

      connection.query(query, params, (err, results) => {
        connection.release();

        if (err) {
          return res.json({
            success: false,
            message: err,
          });
        }

        return res.json({
          success: true,
          data: results,
        });
      });
    });
  } catch (err) {
    logger.error({
      label: "/getApplicationReports",
      message: err,
      timestamp: new Date().toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
      }),
    });

    return res.json({
      success: false,
      message: "Server error",
    });
  }
});

app.post("/getapplication", (req, res) => {
  try {
    const { App_No } = req.body;

    getCentralConnection((err, connection) => {
      if (err) {
        return res.json({ success: false, message: err });
      }

      connection.query(
        'SELECT app.*,sch.Display_Name "Branch_Name",sch.School_Address,sch.Map_Link FROM applications app, school_master sch WHERE app.Branch = sch.School_Code AND App_No = ? ORDER BY Created_At DESC',
        [App_No],
        async (err, rows) => {
          connection.release();

          if (err) {
            return res.json({ success: false, message: err });
          }

          if (rows.length == 0) {
            return res.json({
              success: false,
              message: "Application Not Found",
            });
          }

          return res.json({
            success: true,
            data: rows,
          });
        },
      );
    });
  } catch (err) {
    logger.error({
      label: "/getapplication",
      message: err,
      timestamp: new Date().toLocaleString(undefined, {
        timeZone: "Asia/Kolkata",
      }),
    });
  }
});

app.post("/notifications/gettopics", (req, res) => {
  try {
    getConnection((err, connection) => {
      if (err) {
        return res.json({ success: false, message: err });
      }
      connection.query("SELECT * FROM `topics`", (er, rows) => {
        if (er) {
          return res.json({ success: false, message: er });
        }
        return res.json({
          success: true,
          data: rows.map((row) => row.Topic),
        });
      });
    });
  } catch (err) {
    logger.error({
      label: "/notifications/gettopics",
      message: err,
      timestamp: new Date().toLocaleString(undefined, {
        timeZone: "Asia/Kolkata",
      }),
    });
  }
});

app.post("/notifications/fetchall", (req, res) => {
  try {
    let { Topics } = req.body;
    getConnection((err, connection) => {
      if (err) {
        return res.json({ success: false, message: err });
      }
      let promises = [];
      Topics.forEach((Topic) => {
        promises.push(
          new Promise((resolve, reject) => {
            connection.query(
              "SELECT * FROM `notifications` WHERE Topic = ?",
              [Topic],
              (er, rows) => {
                if (er) {
                  return resolve({ success: false, message: er });
                }
                if (rows.length == 0) {
                  return resolve(null);
                }
                return resolve(rows);
              },
            );
          }),
        );
      });
      Promise.all(promises)
        .then((results) => {
          let data = [];
          results.forEach((result) => {
            if (result) {
              result.forEach((notification) => {
                data.push(notification);
              });
            }
          });
          return res.json({
            success: true,
            data: data,
          });
        })
        .catch((er) => {
          return res.json({ success: false, message: er });
        });
    });
  } catch (err) {
    logger.error({
      label: "/notifications/fetchall",
      message: err,
      timestamp: new Date().toLocaleString(undefined, {
        timeZone: "Asia/Kolkata",
      }),
    });
  }
});

app.post("/notifications/send", (req, res) => {
  try {
    function getDate() {
      var d = new Date();
      var date = d.getDate();
      var month = d.getMonth() + 1;
      var year = d.getFullYear();
      date = date < 10 ? "0" + date : date;
      month = month < 10 ? "0" + month : month;
      return date + "-" + month + "-" + year;
    }
    function InsertNotification() {
      let date = getDate();
      getConnection((err, connection) => {
        if (err) {
          return res.json({ success: false, message: err });
        }
        connection.query(
          "SELECT Id FROM `notifications` ORDER BY Id DESC LIMIT 1",
          (er, rows) => {
            if (er) {
              return res.json({ success: false, message: er });
            }
            let id;
            if (rows.length == 0) {
              id = 1;
            } else {
              id = rows[0].Id + 1;
            }
            connection.query(
              "INSERT INTO `notifications` VALUES('',?,?,?,?,?)",
              [id, Topic, Text, date, isLink],
              (e, result) => {
                if (e) {
                  return res.json({ success: false, message: e });
                }
                return true;
              },
            );
          },
        );
      });
    }
    let { Topic, Text, Temporary, isLink } = req.body;
    if (Topic == "All Members") {
      Topic = "All";
    }
    const message = {
      message: {
        topic: Topic,
        notification: {
          title: "Important Alert",
          body: Text,
        },
      },
    };
    if (isLink) {
      let url = Text.split("#link")[1].trim();
      message.message["data"] = {
        url: url,
      };
      let modified_text = Text.replace(/#link.*?#link/g, "").trim();
      message.message.notification.body =
        modified_text.length == 0 ? "Open this Link " + url : modified_text;
    }
    if (!Temporary) InsertNotification();
    let Token = "";
    TokenFile.getToken()
      .then((token) => {
        Token = token;
      })
      .then(() => {
        fetch(
          "https://fcm.googleapis.com/v1/projects/victoryapp-1/messages:send",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: "Bearer " + Token,
            },
            body: JSON.stringify(message),
          },
        )
          .then((r) => {
            if (r.ok) {
              return res.json({
                success: true,
                message: "Notifications Sent Successfully",
              });
            }
          })
          .catch((err) => {
            res.json({ success: false, message: err });
          });
      });
  } catch (err) {
    logger.error({
      label: "/notifications/send",
      message: err,
      timestamp: new Date().toLocaleString(undefined, {
        timeZone: "Asia/Kolkata",
      }),
    });
  }
});

app.post("/notifications/delete", (req, res) => {
  try {
    let { Id } = req.body;
    getConnection((err, connection) => {
      if (err) {
        return res.json({ success: false, message: err });
      }
      let query = 'DELETE FROM notifications WHERE Id = "' + Id + '"';
      connection.query(query, (err, results) => {
        if (err) {
          return res.json({ success: false, message: err });
        }
        return res.json({
          success: true,
          message: "Notification Deleted Successfully",
        });
      });
    });
  } catch (err) {
    logger.error({
      label: "/notifications/delete",
      message: err,
      timestamp: new Date().toLocaleString(undefined, {
        timeZone: "Asia/Kolkata",
      }),
    });
  }
});

app.get("/getactivity", async (req, res) => {
  function parseLogFile() {
    return new Promise((resolve, reject) => {
      fs.readFile("activity.log", "utf-8", (err, data) => {
        if (err) {
          reject(err);
          return;
        }

        // Split the file content by lines or however your logs are structured
        const logs = data
          .split("\n")
          .filter((line) => line.trim() !== "")
          .map((line) => {
            try {
              return JSON.parse(line);
            } catch (e) {
              console.error("Error parsing JSON:", e);
              return null;
            }
          })
          .filter((log) => log !== null);

        resolve(logs);
      });
    });
  }

  try {
    // Parse the log file
    const logs = await parseLogFile();
    // Apply filters based on query parameters, e.g.:
    const { label, level, task, user, username, start, end } = req.query;

    // Filter logs based on query parameters
    let filteredLogs = logs;

    if (label) {
      filteredLogs = filteredLogs.filter(
        (log) => log.label && log.label.toLowerCase() === label.toLowerCase(),
      );
    }

    if (level) {
      filteredLogs = filteredLogs.filter(
        (log) => log.level && log.level.toLowerCase() === level.toLowerCase(),
      );
    }

    if (task) {
      filteredLogs = filteredLogs.filter(
        (log) =>
          log.message &&
          log.message.task &&
          log.message.task.toLowerCase() === task.toLowerCase(),
      );
    }

    if (user) {
      filteredLogs = filteredLogs.filter(
        (log) =>
          log.message &&
          log.message.user &&
          log.message.user.toLowerCase() === user.toLowerCase(),
      );
    }

    if (username) {
      filteredLogs = filteredLogs.filter(
        (log) =>
          log.message &&
          log.message.username &&
          log.message.username.toLowerCase() === username.toLowerCase(),
      );
    }

    if (start) {
      // Filter logs based on timestamp (start date)
      filteredLogs = filteredLogs.filter(
        (log) => new Date(log.timestamp) >= new Date(start),
      );
    }

    if (end) {
      // Filter logs based on timestamp (end date)
      filteredLogs = filteredLogs.filter(
        (log) => new Date(log.timestamp) <= new Date(end),
      );
    }

    // Send the filtered logs as JSON response
    res.json(filteredLogs);
  } catch (err) {
    res.status(500).json({ error: "Failed to read or parse the log file." });
  }
});

app.listen(PORT, "0.0.0.0", (error) => {
  try {
    if (!error) {
      console.log(
        "Server is successfully running, and app is listening on port " + PORT,
      );
    } else {
      console.log("Error occurred, server can't start", error);
    }
  } catch (err) {
    logger.error({
      label: "/app/listen",
      message: err,
      timestamp: new Date().toLocaleString(undefined, {
        timeZone: "Asia/Kolkata",
      }),
    });
  }
});
